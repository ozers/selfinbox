import crypto from "node:crypto";
import sql from "../db.js";
import { HttpError } from "../lib/http.js";
import { MessageTooLargeError, sendMessage, type OutgoingAttachment } from "../lib/mime.js";
import { loadAttachments, type StoredEmailRef } from "../lib/storage.js";
import { domainOf, normalizeEmail, normalizeLocalPart, stripUnsafeChars } from "../lib/validate.js";

const MAX_RECIPIENTS = 50; // SES limit per message
const MAX_SUBJECT_LEN = 500;

interface Draft {
  from: string;
  to: string[];
  cc: string[];
  subject: string;
  text: string;
  replyToId: string | null;
  forwardOfId: string | null;
}

function parseRecipients(value: unknown, field: string): string[] {
  if (value === undefined || value === null || value === "") return [];
  const list = Array.isArray(value) ? value : [value];
  const recipients = list.map((entry) => {
    const email = normalizeEmail(entry);
    if (!email) throw new HttpError(400, `Invalid address in "${field}": ${String(entry).slice(0, 100)}`);
    return email;
  });
  return [...new Set(recipients)];
}

function optionalId(value: unknown): string | null {
  return typeof value === "string" && value ? value : null;
}

export function parseDraft(body: Record<string, unknown>): Draft {
  const from = normalizeEmail(body.from);
  if (!from) throw new HttpError(400, "A valid sender address is required");

  const to = parseRecipients(body.to, "to");
  const cc = parseRecipients(body.cc, "cc").filter((address) => !to.includes(address));
  if (to.length === 0) throw new HttpError(400, "At least one recipient is required");
  if (to.length + cc.length > MAX_RECIPIENTS) throw new HttpError(400, `At most ${MAX_RECIPIENTS} recipients per email`);

  const subject = typeof body.subject === "string" ? stripUnsafeChars(body.subject).trim() : "";
  if (!subject) throw new HttpError(400, "Subject is required");
  if (subject.length > MAX_SUBJECT_LEN) throw new HttpError(400, "Subject is too long");

  const text = typeof body.bodyText === "string" ? body.bodyText.replaceAll("\0", "") : "";
  if (!text.trim()) throw new HttpError(400, "Message body is required");

  return { from, to, cc, subject, text, replyToId: optionalId(body.inReplyTo), forwardOfId: optionalId(body.forwardOf) };
}

/** Resolve the sender, allowing any mailbox on a domain with an active catch-all. */
async function resolveSender(userId: string, from: string) {
  const [domain] = await sql`
    SELECT id FROM domains WHERE domain = ${domainOf(from)} AND user_id = ${userId} AND status = 'active'
  `;
  if (!domain) throw new HttpError(403, "Sender domain not verified or not found");

  const [address] = await sql`
    SELECT address, display_name, is_active, is_catchall FROM email_addresses
    WHERE domain_id = ${domain.id} AND (LOWER(address) = ${from} OR is_catchall)
    ORDER BY is_catchall ASC LIMIT 1
  `;
  const local = from.slice(0, from.lastIndexOf("@"));
  if (!address || (address.is_catchall && !normalizeLocalPart(local))) {
    throw new HttpError(403, "Sender address not found");
  }
  if (!address.is_active) throw new HttpError(403, "This address is paused. Resume it from the domain page to send.");
  return { domainId: domain.id as string, displayName: address.display_name as string | null };
}

async function findOwnEmail(userId: string, id: string) {
  const [email] = await sql`
    SELECT id, user_id, s3_key, rfc_message_id, attachments_meta FROM emails WHERE id = ${id} AND user_id = ${userId}
  `;
  if (!email) throw new HttpError(404, "The original email no longer exists");
  return email as unknown as StoredEmailRef & { rfc_message_id: string | null };
}

/** Map an SES rejection to something the user can act on. */
export function describeSendError(err: unknown): HttpError {
  if (err instanceof HttpError) return err;
  if (err instanceof MessageTooLargeError) {
    return new HttpError(413, "This email is too large to send. SES allows 10 MB including attachments.");
  }
  const { name = "Error", message = "" } = (err ?? {}) as Error;
  if (name === "MessageRejected" && /not verified/i.test(message)) {
    return new HttpError(
      422,
      "SES refused the address because it isn't verified. New AWS accounts start in the SES sandbox, which only sends to verified addresses. Verify the recipient in SES, or request production access to send to anyone.",
    );
  }
  if (name === "AccountSendingPausedException") {
    return new HttpError(422, "SES has paused sending for this account — check the SES console.");
  }
  if (/throttl/i.test(name) || name === "TooManyRequestsException") {
    return new HttpError(429, "SES is rate-limiting sends right now. Try again in a moment.");
  }
  console.error("[outbound] SES send failed:", name, message);
  if (!wasDefinitelyNotSent(err)) {
    return new HttpError(
      502,
      'Amazon SES didn\'t confirm this email, so it may have been sent. It\'s in Sent as "Unconfirmed". Check with the recipient before you send it again.',
    );
  }
  return new HttpError(502, "SES couldn't send this email. Check the server log for the reason.");
}

// Failures before the request could reach SES.
const NEVER_REACHED = new Set(["CredentialsProviderError", "ENOTFOUND", "EAI_AGAIN", "ECONNREFUSED"]);

/**
 * True when SES can't have accepted the message. A timeout, a dropped connection
 * or a 5xx leaves that open: the answer may have been lost after the mail left.
 */
export function wasDefinitelyNotSent(err: unknown): boolean {
  if (err instanceof HttpError || err instanceof MessageTooLargeError) return true;
  const { name = "", code = "", $metadata } = (err ?? {}) as { name?: string; code?: string; $metadata?: { httpStatusCode?: number } };
  if (NEVER_REACHED.has(name) || NEVER_REACHED.has(code)) return true;
  const status = $metadata?.httpStatusCode ?? 0;
  return status >= 400 && status < 500;
}

export async function sendUserEmail(userId: string, draft: Draft) {
  const sender = await resolveSender(userId, draft.from);
  const repliedTo = draft.replyToId ? await findOwnEmail(userId, draft.replyToId) : null;
  let attachments: OutgoingAttachment[] = [];
  if (draft.forwardOfId) {
    const original = await findOwnEmail(userId, draft.forwardOfId);
    attachments = await loadAttachments(original).catch((err) => {
      console.error(`[outbound] attachments of ${original.id} unavailable:`, err);
      throw new HttpError(502, "Couldn't load the original attachments, so nothing was sent. Try again.");
    });
  }

  // Written before the SES call: if we die in between, the email shows up as
  // unconfirmed instead of having been sent without a trace.
  const id = crypto.randomUUID();
  await sql`
    INSERT INTO emails (id, user_id, domain_id, address, direction, from_addr, to_addrs, cc_addrs, subject, body_text, is_read, delivery_status)
    VALUES (${id}, ${userId}, ${sender.domainId}, ${draft.from}, 'outbound', ${draft.from}, ${JSON.stringify(draft.to)},
            ${JSON.stringify(draft.cc)}, ${draft.subject}, ${draft.text}, true, 'sending')
  `;

  let messageId: string;
  try {
    messageId = await sendMessage({
      from: { name: sender.displayName, address: draft.from },
      to: draft.to,
      cc: draft.cc,
      subject: draft.subject,
      text: draft.text,
      inReplyTo: repliedTo?.rfc_message_id ?? undefined,
      attachments,
    });
  } catch (err) {
    // Rejected: the user still has the draft, so drop the row. Otherwise it
    // stays as unconfirmed, because the recipient may have the email.
    if (wasDefinitelyNotSent(err)) await sql`DELETE FROM emails WHERE id = ${id}`;
    throw describeSendError(err);
  }

  const [email] = await sql`
    UPDATE emails SET delivery_status = 'sent', delivery_updated_at = NOW(), ses_message_id = ${messageId}
    WHERE id = ${id} RETURNING *
  `;
  return email;
}
