import crypto from "node:crypto";
import sql from "../db.js";
import { ingestAttachments, quarantineAll } from "../lib/attachments.js";
import { parseRawEmail, type ParsedEmail } from "../lib/email-parser.js";
import { MessageTooLargeError, sendMessage, type OutgoingMessage } from "../lib/mime.js";
import { getObjectBytes, loadAttachments, type StoredEmailRef } from "../lib/storage.js";
import { domainOf } from "../lib/validate.js";
import { evaluateReceipt, type ReceiptVerdict } from "../lib/verdict.js";

const FORWARDED_HEADER = "X-Selfinbox-Forwarded";
const S3_KEY_RE = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,511}$/;

interface Route {
  recipient: string;
  domain: { id: string; user_id: string };
  address: {
    id: string;
    address: string;
    is_active: boolean;
    forwarding_to: string | null;
    forwarding_verified_at: Date | null;
  };
}

/** Handle an SES "Received" notification: fetch, parse, store and optionally forward. */
export async function handleInboundNotification(message: any): Promise<void> {
  const messageId: string | undefined = message?.mail?.messageId;
  const receipt = message?.receipt;
  if (!messageId || !receipt) {
    console.error("[inbound] notification without receipt or message id, dropping");
    return;
  }

  const routes = await resolveRoutes(receipt.recipients ?? []);
  if (routes.length === 0) {
    console.log(`[inbound] ${messageId}: no active domain or address matched`);
    return;
  }

  const { key, raw } = await fetchRawEmail(receipt.action?.objectKey, messageId);
  const parsed = await parseRawEmail(raw);
  const verdict = evaluateReceipt(receipt);

  for (const route of routes) {
    const stored = await storeEmail({ route, messageId, key, parsed, verdict });
    if (stored) await forwardIfConfigured(stored, route, parsed, verdict);
  }
}

async function resolveRoutes(recipients: string[]): Promise<Route[]> {
  const routes: Route[] = [];
  for (const raw of recipients) {
    const recipient = raw.toLowerCase();
    const [domain] = await sql<Route["domain"][]>`
      SELECT id, user_id FROM domains WHERE domain = ${domainOf(recipient)} AND status = 'active'
    `;
    if (!domain) continue;
    // An exact address beats the catch-all.
    const [address] = await sql<Route["address"][]>`
      SELECT * FROM email_addresses
      WHERE domain_id = ${domain.id} AND (LOWER(address) = ${recipient} OR is_catchall)
      ORDER BY is_catchall ASC LIMIT 1
    `;
    if (address) routes.push({ recipient, domain, address });
  }
  return routes;
}

/**
 * Fetch the raw message. The bucket is pinned to our own config; only the key
 * comes from the notification. Deployments whose receipt rule publishes through
 * a separate SNS action don't include a key, so fall back to the prefix the
 * rule writes under.
 */
async function fetchRawEmail(objectKey: unknown, messageId: string): Promise<{ key: string; raw: Buffer }> {
  const candidates = [objectKey, `incoming/${messageId}`].filter(
    (key): key is string => typeof key === "string" && S3_KEY_RE.test(key) && !key.includes(".."),
  );
  let lastError: unknown = new Error("no usable S3 key in notification");
  for (const key of new Set(candidates)) {
    try {
      const raw = await getObjectBytes(key);
      if (raw?.byteLength) return { key, raw };
      lastError = new Error(`S3 object ${key} is empty`);
    } catch (err) {
      lastError = err;
    }
  }
  // Thrown so the webhook answers 5xx and SNS retries.
  throw lastError;
}

async function storeEmail(input: {
  route: Route;
  messageId: string;
  key: string;
  parsed: ParsedEmail;
  verdict: ReceiptVerdict;
}): Promise<StoredEmailRef | null> {
  const { route, messageId, key, parsed, verdict } = input;
  const { address } = route.address;

  // SNS delivers at least once. This skips the attachment work on a redelivery;
  // ON CONFLICT below is the race-safe backstop.
  const [duplicate] = await sql`SELECT 1 FROM emails WHERE ses_message_id = ${messageId} AND address = ${address}`;
  if (duplicate) return null;

  const id = crypto.randomUUID();
  const userId = route.domain.user_id;
  const ingested = await ingestAttachments(parsed.attachments, userId, id);
  const attachments = verdict.hasVirus ? quarantineAll(ingested, "virus detected by Amazon SES") : ingested;
  const hasQuarantined = attachments.some((att) => att.quarantined);

  const inserted = await sql`
    INSERT INTO emails (
      id, user_id, domain_id, address, delivered_to, direction, from_addr, from_name, reply_to, to_addrs, cc_addrs, subject,
      body_text, body_html, ses_message_id, rfc_message_id, s3_key, attachments_meta, has_quarantined,
      is_spam, auth_results
    ) VALUES (
      ${id}, ${userId}, ${route.domain.id}, ${address}, ${route.recipient}, 'inbound', ${parsed.from},
      ${parsed.fromName || null}, ${parsed.replyTo},
      ${JSON.stringify(parsed.to)}, ${JSON.stringify(parsed.cc)}, ${parsed.subject},
      ${parsed.bodyText}, ${parsed.bodyHtml}, ${messageId}, ${parsed.messageId}, ${key},
      ${sql.json(attachments as any)}, ${hasQuarantined}, ${verdict.isSpam}, ${sql.json(verdict.results as any)}
    )
    ON CONFLICT (ses_message_id, address) DO NOTHING
  `;
  if (inserted.count === 0) return null;

  console.log(`[inbound] stored ${id} (${attachments.length} attachments, spam=${verdict.isSpam})`);
  return { id, user_id: userId, s3_key: key, attachments_meta: attachments };
}

function forwardSkipReason(route: Route, parsed: ParsedEmail, verdict: ReceiptVerdict): string | null {
  // Relaying spam or malware would burn the reputation of the user's domain.
  if (verdict.hasVirus) return "Not forwarded: a virus was detected";
  if (verdict.isSpam) return "Not forwarded: classified as spam";
  if (parsed.headers.has(FORWARDED_HEADER.toLowerCase())) return "Not forwarded: already forwarded once (loop protection)";
  if (!route.address.is_active) return "Not forwarded: this address is paused";
  if (!route.address.forwarding_verified_at) return "Not forwarded: the destination hasn't confirmed yet";
  return null;
}

async function forwardIfConfigured(
  email: StoredEmailRef,
  route: Route,
  parsed: ParsedEmail,
  verdict: ReceiptVerdict,
): Promise<void> {
  const target = route.address.forwarding_to;
  if (!target) return;

  const skipped = forwardSkipReason(route, parsed, verdict);
  if (skipped) {
    await sql`UPDATE emails SET forward_status = 'skipped', forward_detail = ${skipped} WHERE id = ${email.id}`;
    return;
  }

  // The mail is stored already, so a failed forward must not make SNS retry —
  // the redelivery would be ignored as a duplicate. Record it for the UI instead.
  try {
    const { messageId, note } = await forwardMessage(email, route.recipient, target, parsed);
    await sql`
      UPDATE emails SET forward_status = 'forwarded', forward_message_id = ${messageId}, forward_detail = ${note}
      WHERE id = ${email.id}
    `;
  } catch (err) {
    const detail = (err as Error).message;
    console.error(`[inbound] forwarding ${email.id} failed:`, detail);
    await sql`UPDATE emails SET forward_status = 'failed', forward_detail = ${detail} WHERE id = ${email.id}`;
  }
}

async function forwardMessage(email: StoredEmailRef, source: string, target: string, parsed: ParsedEmail) {
  const message: OutgoingMessage = {
    // SES only sends from our own domain, so the original sender goes in the
    // name and Reply-To: replies still reach them.
    from: { name: `${parsed.fromName || parsed.from} via ${source}`.replace(/["<>]/g, ""), address: source },
    to: [target],
    replyTo: parsed.replyTo || parsed.from || undefined,
    subject: `Fwd: ${parsed.subject}`,
    text: parsed.bodyText || parsed.subject,
    html: parsed.bodyHtml || undefined,
    headers: { [FORWARDED_HEADER]: "1" },
    attachments: await loadAttachments(email),
  };
  try {
    return { messageId: await sendMessage(message), note: null };
  } catch (err) {
    if (!(err instanceof MessageTooLargeError) || !message.attachments?.length) throw err;
    const note = "Attachments were too large to forward; open the message in your inbox to get them.";
    const messageId = await sendMessage({
      ...message,
      attachments: [],
      text: `${message.text}\n\n[${note}]`,
      html: message.html && `${message.html}<p>[${note}]</p>`,
    });
    return { messageId, note };
  }
}
