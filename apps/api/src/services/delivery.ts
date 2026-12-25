import sql from "../db.js";

// Complaints within the window that suspend an account. One can be malicious
// or a mis-click; a small rolling threshold is the AWS-recommended posture.
const COMPLAINT_THRESHOLD = Number(process.env.COMPLAINT_SUSPEND_THRESHOLD) || 3;
const COMPLAINT_WINDOW_DAYS = 30;

export type DeliveryStatus = "sending" | "sent" | "delivered" | "soft_bounced" | "complained" | "bounced";

// Events arrive out of order and per recipient. The most severe one wins, so a
// late "delivered" for one recipient can't hide another's bounce.
// "soft_bounced" ranks below "delivered" because out-of-office replies are
// reported as transient bounces after a successful delivery.
const SEVERITY: DeliveryStatus[] = ["sending", "sent", "soft_bounced", "delivered", "complained", "bounced"];

// SES can report on a message before we've stored its id.
const ID_GRACE_MS = 30_000;

interface DeliveryEvent {
  status: DeliveryStatus;
  detail: string | null;
  recipients: string[];
  feedbackId: string | null;
  permanent: boolean;
}

interface BouncedRecipient {
  emailAddress?: string;
  diagnosticCode?: string;
  status?: string;
}

function parseBounce(bounce: any): DeliveryEvent {
  const recipients: BouncedRecipient[] = bounce.bouncedRecipients ?? [];
  const permanent = bounce.bounceType === "Permanent";
  const detail = recipients
    .map((r) => `${r.emailAddress}: ${r.diagnosticCode ?? r.status ?? bounce.bounceSubType ?? "bounced"}`)
    .join("\n");
  return {
    status: permanent ? "bounced" : "soft_bounced",
    detail: detail || bounce.bounceSubType || null,
    recipients: recipients.map((r) => r.emailAddress ?? "").filter(Boolean),
    feedbackId: bounce.feedbackId ?? null,
    permanent,
  };
}

function parseComplaint(complaint: any): DeliveryEvent {
  const recipients: string[] = (complaint.complainedRecipients ?? []).map((r: any) => r.emailAddress).filter(Boolean);
  return {
    status: "complained",
    detail: `Marked as spam by ${recipients.join(", ") || "a recipient"}`,
    recipients,
    feedbackId: complaint.feedbackId ?? null,
    permanent: true,
  };
}

export function parseDeliveryEvent(message: any): DeliveryEvent | null {
  switch (message?.notificationType) {
    case "Bounce":
      return message.bounce ? parseBounce(message.bounce) : null;
    case "Complaint":
      return message.complaint ? parseComplaint(message.complaint) : null;
    case "Delivery":
      return { status: "delivered", detail: null, recipients: message.delivery?.recipients ?? [], feedbackId: null, permanent: false };
    default:
      return null;
  }
}

/** Handle an SES bounce / complaint / delivery notification. */
export async function handleDeliveryNotification(message: any): Promise<void> {
  const event = parseDeliveryEvent(message);
  const messageId: string | undefined = message?.mail?.messageId;
  if (!event || !messageId) return;

  const [sent] = await sql`
    SELECT id, user_id FROM emails WHERE ses_message_id = ${messageId} AND direction = 'outbound'
  `;
  if (sent) {
    await recordOutcome(sent.id, event);
    if (event.feedbackId) await recordFeedback(sent.user_id, event, message);
    return;
  }

  const [forwarded] = await sql`SELECT id, address, domain_id FROM emails WHERE forward_message_id = ${messageId}`;
  if (forwarded) {
    await recordForwardOutcome(forwarded, event);
    return;
  }

  // SNS retries after 20 seconds, when the id has been stored. System mail never
  // gets a row, so its reports are retried once or twice and then dropped below.
  if (Date.now() - Date.parse(message.mail.timestamp) < ID_GRACE_MS) {
    throw new Error(`no email stored for ${messageId} yet`);
  }

  // System mail (verification, reset) or SMTP traffic: nothing to update, but a
  // failure is worth a trace since nobody else will see it.
  if (event.status !== "delivered") {
    console.warn(`[delivery] ${event.status} for untracked message ${messageId}`);
  }
}

async function recordOutcome(emailId: string, event: DeliveryEvent): Promise<void> {
  const outranked = SEVERITY.slice(0, SEVERITY.indexOf(event.status) + 1);
  await sql`
    UPDATE emails
    SET delivery_status = ${event.status}, delivery_detail = ${event.detail}, delivery_updated_at = NOW()
    WHERE id = ${emailId} AND (delivery_status IS NULL OR delivery_status = ANY(${outranked}))
  `;
}

async function recordFeedback(userId: string, event: DeliveryEvent, message: any): Promise<void> {
  const type = event.status === "complained" ? "complaint" : event.permanent ? "hard" : "soft";
  // SNS delivers at least once. Keying on the feedback id keeps a redelivered
  // complaint from counting twice toward suspension.
  await sql`
    INSERT INTO bounce_events (id, user_id, type, raw)
    VALUES (${event.feedbackId}, ${userId}, ${type}, ${JSON.stringify(message.complaint ?? message.bounce)})
    ON CONFLICT (id) DO NOTHING
  `;
  if (type !== "complaint") return;

  const suspended = await sql`
    UPDATE users SET suspended_at = NOW()
    WHERE id = ${userId} AND suspended_at IS NULL AND (
      SELECT COUNT(*) FROM bounce_events
      WHERE user_id = ${userId} AND type = 'complaint'
        AND created_at >= NOW() - make_interval(days => ${COMPLAINT_WINDOW_DAYS})
    ) >= ${COMPLAINT_THRESHOLD}
  `;
  if (suspended.count > 0) console.warn(`[delivery] complaint threshold reached, suspended user ${userId}`);
}

async function recordForwardOutcome(email: any, event: DeliveryEvent): Promise<void> {
  if (event.status === "delivered") {
    await sql`UPDATE emails SET forward_status = 'delivered' WHERE id = ${email.id} AND forward_status = 'forwarded'`;
    return;
  }
  if (!event.permanent) return;

  await sql`UPDATE emails SET forward_status = 'failed', forward_detail = ${event.detail} WHERE id = ${email.id}`;
  // The destination is dead or rejected us. Stop relaying to it until its owner
  // confirms again — repeated bounces and complaints hurt the whole account.
  await sql`
    UPDATE email_addresses SET forwarding_verified_at = NULL
    WHERE domain_id = ${email.domain_id} AND address = ${email.address}
      AND LOWER(forwarding_to) = ANY(${event.recipients.map((r) => r.toLowerCase())})
  `;
  console.warn(`[delivery] forwarding paused for email ${email.id}: destination ${event.status}`);
}
