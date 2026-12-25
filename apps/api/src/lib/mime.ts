import { SendRawEmailCommand } from "@aws-sdk/client-ses";
import MailComposer from "nodemailer/lib/mail-composer/index.js";
import { ses } from "./aws.js";

// SES caps SendRawEmail at 10 MB after base64 encoding.
const MAX_RAW_BYTES = 10_000_000;

export interface OutgoingAttachment {
  filename: string;
  contentType: string;
  content: Buffer;
  cid?: string;
}

export interface OutgoingMessage {
  from: { name: string | null; address: string };
  to: string[];
  cc?: string[];
  replyTo?: string;
  subject: string;
  text: string;
  html?: string;
  inReplyTo?: string;
  headers?: Record<string, string>;
  attachments?: OutgoingAttachment[];
}

export class MessageTooLargeError extends Error {}

/** Build the MIME message. The composer handles header encoding (non-ASCII names, subjects). */
export function buildMime(message: OutgoingMessage): Promise<Buffer> {
  const { from, inReplyTo, ...rest } = message;
  return new MailComposer({
    ...rest,
    from: { name: from.name ?? "", address: from.address },
    ...(inReplyTo ? { inReplyTo, references: inReplyTo } : {}),
    // Never let message content make the server read local files or fetch URLs.
    disableFileAccess: true,
    disableUrlAccess: true,
  }).compile().build();
}

/** Send through SES and return its message id, the key for later bounce/delivery events. */
export async function sendMessage(message: OutgoingMessage): Promise<string> {
  const raw = await buildMime(message);
  if (raw.byteLength > MAX_RAW_BYTES) {
    throw new MessageTooLargeError("Message exceeds the 10 MB SES limit");
  }
  const result = await ses.send(
    new SendRawEmailCommand({
      Source: message.from.address,
      Destinations: [...message.to, ...(message.cc ?? [])],
      RawMessage: { Data: raw },
    }),
  );
  if (!result.MessageId) throw new Error("SES returned no message id");
  return result.MessageId;
}
