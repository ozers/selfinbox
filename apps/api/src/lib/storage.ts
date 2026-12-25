import { DeleteObjectCommand, GetObjectCommand } from "@aws-sdk/client-s3";
import sql from "../db.js";
import { s3, S3_INBOUND_BUCKET } from "./aws.js";
import { parseAttachmentMeta, s3Key } from "./attachments.js";
import type { OutgoingAttachment } from "./mime.js";

export interface StoredEmailRef {
  id: string;
  user_id: string;
  s3_key: string | null;
  attachments_meta: unknown;
}

export async function getObjectBytes(key: string): Promise<Buffer | null> {
  const object = await s3.send(new GetObjectCommand({ Bucket: S3_INBOUND_BUCKET, Key: key }));
  const bytes = await object.Body?.transformToByteArray();
  return bytes ? Buffer.from(bytes) : null;
}

/** Load an email's safe attachments so it can be forwarded with them. */
export async function loadAttachments(email: StoredEmailRef): Promise<OutgoingAttachment[]> {
  const safe = parseAttachmentMeta(email.attachments_meta).filter((att) => !att.quarantined);
  return Promise.all(
    safe.map(async (att) => {
      const content = await getObjectBytes(s3Key(email.user_id, email.id, att.idx));
      if (!content) throw new Error(`Attachment ${att.idx} of ${email.id} is empty`);
      return {
        filename: att.filename,
        contentType: att.contentType,
        content,
        ...(att.contentId ? { cid: att.contentId } : {}),
      };
    }),
  );
}

/**
 * Remove the S3 objects behind already-deleted email rows. Best effort: the
 * rows are gone, so a failure here only leaves an orphaned object behind.
 */
export async function deleteStoredObjects(emails: StoredEmailRef[]): Promise<void> {
  const keys = new Set<string>();
  for (const email of emails) {
    for (const att of parseAttachmentMeta(email.attachments_meta)) {
      keys.add(s3Key(email.user_id, email.id, att.idx));
    }
  }

  // One raw message is shared by every recipient on this instance, so it may
  // still back another user's copy.
  const rawKeys = [...new Set(emails.map((e) => e.s3_key).filter((k): k is string => !!k))];
  if (rawKeys.length > 0) {
    const stillUsed = await sql`SELECT DISTINCT s3_key FROM emails WHERE s3_key = ANY(${rawKeys})`;
    const used = new Set(stillUsed.map((row) => row.s3_key));
    for (const key of rawKeys) if (!used.has(key)) keys.add(key);
  }

  let failed = 0;
  let lastError: unknown;
  const queue = [...keys];
  const worker = async () => {
    for (let key = queue.pop(); key; key = queue.pop()) {
      try {
        await s3.send(new DeleteObjectCommand({ Bucket: S3_INBOUND_BUCKET, Key: key }));
      } catch (err) {
        failed++;
        lastError = err;
      }
    }
  };
  await Promise.all(Array.from({ length: 8 }, worker));
  if (failed > 0) {
    console.error(`[storage] ${failed}/${keys.size} S3 objects not deleted (does the IAM user have s3:DeleteObject?):`, (lastError as Error)?.message);
  }
}
