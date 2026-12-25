import { Hono, type Context } from "hono";
import type { AppVariables } from "../lib/context.js";
import sql from "../db.js";
import { INLINE_IMAGE_MIMES, isActiveMime, parseAttachmentMeta, s3Key } from "../lib/attachments.js";
import { HttpError, readJson } from "../lib/http.js";
import { deleteStoredObjects, getObjectBytes, type StoredEmailRef } from "../lib/storage.js";
import { HOUR_MS } from "../lib/tokens.js";
import { authMiddleware } from "../middleware/auth.js";
import { rateLimit } from "../middleware/rate-limit.js";
import { serializeEmail, serializeEmailSummary } from "../serializers.js";
import { parseDraft, sendUserEmail } from "../services/outbound.js";

const emails = new Hono<{ Variables: AppVariables }>();

emails.use("*", authMiddleware);

const PAGE_SIZE = 50;

const sendLimit = rateLimit({
  scope: "send",
  windowMs: HOUR_MS,
  max: Number(process.env.SEND_LIMIT_PER_HOUR) || 200,
  key: (c) => c.get("userId"),
});

function searchCondition(term: string | undefined) {
  if (!term) return sql``;
  const like = `%${term.replace(/[\\%_]/g, "\\$&")}%`;
  return sql`AND (e.subject ILIKE ${like} OR e.from_addr ILIKE ${like} OR e.from_name ILIKE ${like} OR e.to_addrs ILIKE ${like} OR e.body_text ILIKE ${like})`;
}

function folderCondition(folder: string | undefined) {
  switch (folder) {
    case "spam": return sql`AND e.is_spam`;
    case "inbound": return sql`AND e.direction = 'inbound' AND NOT e.is_spam`;
    case "outbound": return sql`AND e.direction = 'outbound'`;
    default: return sql`AND NOT e.is_spam`;
  }
}

function statusCondition(status: string | undefined) {
  switch (status) {
    case "read": return sql`AND e.is_read`;
    case "unread": return sql`AND NOT e.is_read`;
    case "failed": return sql`AND e.delivery_status IN ('bounced', 'soft_bounced', 'complained')`;
    default: return sql``;
  }
}

// Keyset cursor: "<timestamp>|<id>" of the last row, at full database precision.
function cursorCondition(cursor: string | undefined) {
  if (!cursor) return sql``;
  const [timestamp, id] = cursor.split("|");
  if (!timestamp || !id || Number.isNaN(Date.parse(timestamp))) throw new HttpError(400, "Invalid cursor");
  return sql`AND (e.created_at, e.id) < (${timestamp}::text::timestamptz, ${id})`;
}

// GET /api/emails
emails.get("/", async (c) => {
  const { domain, address, folder, status, search, cursor } = c.req.query();
  const rows = await sql`
    SELECT e.id, e.direction, e.from_addr, e.from_name, e.to_addrs, e.subject, e.is_read, e.is_spam, e.created_at, e.address,
           e.delivered_to, e.has_quarantined, e.delivery_status, e.forward_status, LEFT(e.body_text, 160) AS snippet,
           CASE jsonb_typeof(e.attachments_meta) WHEN 'array' THEN jsonb_array_length(e.attachments_meta) ELSE 0 END AS attachment_count,
           to_char(e.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_ts
    FROM emails e
    WHERE e.user_id = ${c.get("userId")}
      ${domain ? sql`AND e.domain_id IN (SELECT id FROM domains WHERE domain = ${domain})` : sql``}
      ${address ? sql`AND e.address = ${address}` : sql``}
      ${folderCondition(folder)} ${statusCondition(status)} ${searchCondition(search)} ${cursorCondition(cursor)}
    ORDER BY e.created_at DESC, e.id DESC
    LIMIT ${PAGE_SIZE + 1}
  `;
  const page = rows.slice(0, PAGE_SIZE);
  const last = page.at(-1);
  return c.json({
    emails: page.map(serializeEmailSummary),
    nextCursor: rows.length > PAGE_SIZE && last ? `${last.cursor_ts}|${last.id}` : null,
  });
});

async function requireEmail(c: Context<{ Variables: AppVariables }>) {
  const [email] = await sql`SELECT * FROM emails WHERE id = ${c.req.param("id")!} AND user_id = ${c.get("userId")}`;
  if (!email) throw new HttpError(404, "Email not found");
  return email;
}

// GET /api/emails/:id
emails.get("/:id", async (c) => c.json(serializeEmail(await requireEmail(c))));

const MAX_BULK = 200;

function parseIds(ids: unknown): string[] {
  if (!Array.isArray(ids) || ids.length === 0 || ids.length > MAX_BULK || !ids.every((id) => typeof id === "string")) {
    throw new HttpError(400, `Choose between 1 and ${MAX_BULK} emails`);
  }
  return ids;
}

// PUT /api/emails — read state and spam filing, for one or many emails.
// Only received mail can be spam, so isSpam leaves sent mail as it is.
emails.put("/", async (c) => {
  const { ids, isRead, isSpam } = await readJson(c);
  if (typeof isRead !== "boolean" && typeof isSpam !== "boolean") throw new HttpError(400, "Nothing to change");
  const updated = await sql`
    UPDATE emails SET
      is_read = ${typeof isRead === "boolean" ? isRead : sql`is_read`},
      is_spam = ${typeof isSpam === "boolean" ? sql`(direction = 'inbound' AND ${isSpam})` : sql`is_spam`}
    WHERE id = ANY(${parseIds(ids)}) AND user_id = ${c.get("userId")}
    RETURNING id
  `;
  return c.json({ updated: updated.length });
});

// POST /api/emails/send
emails.post("/send", sendLimit, async (c) => {
  const user = c.get("user");
  if (user.suspended_at) {
    throw new HttpError(403, "Sending is suspended because too many recipients marked your mail as spam.");
  }
  // Otherwise anyone could register with an address they don't own and relay.
  if (!user.email_verified_at) throw new HttpError(403, "Please verify your email before sending.");

  const email = await sendUserEmail(user.id, parseDraft(await readJson(c)));
  return c.json(serializeEmail(email), 201);
});

// GET /api/emails/:id/attachments/:idx
//
// Attachments are hostile input. They download by default (inline only for
// verified image types), active content is served as text/plain, and the
// response is sandboxed in case a browser renders it anyway.
emails.get("/:id/attachments/:idx", async (c) => {
  const email = await requireEmail(c);
  const idx = Number(c.req.param("idx"));
  const att = parseAttachmentMeta(email.attachments_meta).find((a) => a.idx === idx);
  if (!att) throw new HttpError(404, "Attachment not found");

  // Derived from the authenticated user, never read from stored metadata, so
  // tampered metadata can't point at another user's files.
  const key = s3Key(c.get("userId"), email.id, idx);
  const body = await getObjectBytes(key).catch((err) => {
    console.error(`[emails] S3 fetch failed for ${key}:`, err);
    return null;
  });
  if (!body) throw new HttpError(502, "Attachment unavailable");

  const inline =
    c.req.query("inline") === "1" && att.isInline && !att.quarantined && INLINE_IMAGE_MIMES.has(att.contentType);
  const asciiName = att.filename.replace(/[^\x20-\x7e]|["\\]/g, "_");

  return new Response(new Uint8Array(body), {
    headers: {
      "Content-Type": isActiveMime(att.contentType) ? "text/plain; charset=utf-8" : att.contentType,
      "Content-Disposition": `${inline ? "inline" : "attachment"}; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(att.filename)}`,
      "Content-Security-Policy": "default-src 'none'; sandbox; frame-ancestors 'none'",
      "Cache-Control": "private, no-store",
    },
  });
});

// POST /api/emails/delete — a DELETE with a body isn't reliable through proxies
emails.post("/delete", async (c) => {
  const { ids } = await readJson(c);
  const deleted = await sql<StoredEmailRef[]>`
    DELETE FROM emails WHERE id = ANY(${parseIds(ids)}) AND user_id = ${c.get("userId")}
    RETURNING id, user_id, s3_key, attachments_meta
  `;
  await deleteStoredObjects([...deleted]);
  return c.json({ deleted: deleted.length });
});

export default emails;
