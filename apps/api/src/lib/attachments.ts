import { PutObjectCommand } from "@aws-sdk/client-s3";
import { fileTypeFromBuffer } from "file-type";
import crypto from "node:crypto";
import path from "node:path";
import type { Attachment as MailAttachment } from "mailparser";
import { s3, S3_INBOUND_BUCKET } from "./aws.js";
import { scanBufferIfEnabled } from "./clamav.js";
import { stripUnsafeChars } from "./validate.js";

// ── Config (env-overridable; sane defaults for self-hosters) ─────────────────

function envInt(key: string, fallback: number): number {
  const v = process.env[key];
  if (!v) return fallback;
  const n = parseInt(v, 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

const MAX_ATTACHMENTS_PER_EMAIL = envInt("ATTACHMENT_MAX_COUNT", 20);
const MAX_ATTACHMENT_SIZE_BYTES = envInt("ATTACHMENT_MAX_SIZE_MB", 25) * 1024 * 1024;
const MAX_TOTAL_SIZE_BYTES = envInt("ATTACHMENT_MAX_TOTAL_MB", 40) * 1024 * 1024;

// Extensions that ship native code or active content. Default blocklist —
// override via ATTACHMENT_EXT_BLOCKLIST (comma-separated, leading dot
// optional). Items here aren't deleted; they're marked quarantined so the
// user can still opt-in to download with an explicit warning.
const DEFAULT_BLOCKLIST = [
  "exe", "scr", "bat", "cmd", "com", "vbs", "vbe", "js", "jse", "wsh", "wsf",
  "msi", "msp", "mst", "lnk", "iso", "img", "jar", "ps1", "psm1", "reg",
  "hta", "cpl", "scf", "pif", "gadget", "inf", "ins", "isp", "msc",
  "dll", "so", "dylib", "app", "deb", "rpm", "apk", "dmg",
];

function parseBlocklist(): Set<string> {
  const raw = process.env.ATTACHMENT_EXT_BLOCKLIST;
  const list = raw
    ? raw.split(",").map((s) => s.trim().toLowerCase().replace(/^\./, "")).filter(Boolean)
    : DEFAULT_BLOCKLIST;
  return new Set(list);
}

const BLOCKLIST = parseBlocklist();

// Active-content MIME types that must never be served inline regardless of
// whether the extension was on the blocklist.
const ACTIVE_MIME_PREFIXES = ["text/html", "image/svg", "application/xhtml", "application/javascript", "application/x-javascript", "text/javascript"];

// Image types we will allow to render inline (after magic-byte verification).
export const INLINE_IMAGE_MIMES = new Set([
  "image/png", "image/jpeg", "image/gif", "image/webp", "image/bmp", "image/x-icon",
]);

// ── Sanitization helpers ─────────────────────────────────────────────────────

/**
 * Sanitize an untrusted attachment filename. Strips path separators, control
 * characters, bidi overrides (the `coexe.doc` trick), null bytes, and
 * normalizes unicode. Falls back to `attachment-{n}` if nothing usable
 * remains.
 */
export function sanitizeFilename(raw: string | undefined, fallbackIndex: number): string {
  if (!raw) return `attachment-${fallbackIndex}`;
  let s = raw.normalize("NFKC");
  // Strip directory components — `path.basename` handles both / and \ on posix.
  s = path.basename(s.replace(/\\/g, "/"));
  s = stripUnsafeChars(s);
  // Collapse whitespace + trim.
  s = s.replace(/\s+/g, " ").trim();
  // Forbid leading dots (hidden files on unix).
  s = s.replace(/^\.+/, "");
  // Cap length (255 bytes is the typical filesystem limit, but be conservative).
  if (Buffer.byteLength(s, "utf8") > 200) {
    const ext = path.extname(s);
    const base = s.slice(0, s.length - ext.length);
    s = base.slice(0, 200 - Buffer.byteLength(ext, "utf8")) + ext;
  }
  return s || `attachment-${fallbackIndex}`;
}

// The sender picks the type, and it ends up in HTTP headers. The S3 client
// throws on characters a header can't carry, which would fail the whole email.
const MIME_TYPE_RE = /^[a-z0-9!#$&^_.+-]{1,127}\/[a-z0-9!#$&^_.+-]{1,127}$/;

export function normalizeMimeType(raw: string | undefined): string {
  const type = (raw ?? "").toLowerCase();
  return MIME_TYPE_RE.test(type) ? type : "application/octet-stream";
}

function extOf(name: string): string {
  return path.extname(name).slice(1).toLowerCase();
}

export function isActiveMime(mime: string): boolean {
  const m = mime.toLowerCase();
  return ACTIVE_MIME_PREFIXES.some((p) => m.startsWith(p));
}

// ── S3 ───────────────────────────────────────────────────────────────────────

export function s3Key(userId: string, emailId: string, idx: number): string {
  return `attachments/${userId}/${emailId}/${idx}`;
}

// ── Metadata shape (matches what the API serializer returns + the JSONB blob) ─

export interface AttachmentMeta {
  idx: number;
  filename: string;
  contentType: string;        // sniffed/canonical type we trust
  declaredType: string;       // what the email claimed
  size: number;
  contentId: string | null;   // for inline rendering (cid:)
  isInline: boolean;
  s3Key: string;
  sha256: string;
  quarantined: boolean;
  quarantineReason: string | null;
}

// ── Ingest ───────────────────────────────────────────────────────────────────

/** Read the JSONB column, which may arrive parsed or (legacy rows) as a string. */
export function parseAttachmentMeta(value: unknown): AttachmentMeta[] {
  const parsed = typeof value === "string" && value ? JSON.parse(value) : value;
  return Array.isArray(parsed) ? parsed : [];
}

/** Quarantine every attachment, keeping any more specific reason already set. */
export function quarantineAll(attachments: AttachmentMeta[], reason: string): AttachmentMeta[] {
  return attachments.map((att) => ({
    ...att,
    isInline: false,
    quarantined: true,
    quarantineReason: att.quarantineReason ?? reason,
  }));
}

interface Threat {
  buffer: Buffer;
  label: string;
  filename: string;
  declaredType: string;
  sniffedMime: string | null;
}

/** Why an attachment should be quarantined, or null when it looks fine. */
async function findThreat({ buffer, label, filename, declaredType, sniffedMime }: Threat): Promise<string | null> {
  // First, so a real virus signature wins over the cosmetic reasons below.
  const verdict = await scanBufferIfEnabled(buffer, label);
  if (verdict.status === "infected") return `virus detected: ${verdict.signature}`;

  const ext = extOf(filename);
  if (BLOCKLIST.has(ext)) return `extension .${ext} is on the blocklist`;
  if (!sniffedMime) return null;
  if (isActiveMime(sniffedMime)) return `active content detected (${sniffedMime})`;

  // Mail clients often send a slightly wrong type, so only a different family
  // (an "image" that is really a zip) is treated as the polyglot trick.
  const familyDiffers = declaredType.split("/")[0] !== sniffedMime.split("/")[0];
  if (declaredType !== "application/octet-stream" && familyDiffers) {
    return `declared type ${declaredType} does not match actual content ${sniffedMime}`;
  }
  return null;
}

/**
 * Process attachments from a parsed inbound email: enforce limits, sniff magic
 * bytes, sanitize filenames, upload to S3, and return the metadata to store on
 * the email row. An S3 failure throws so the whole notification is retried —
 * skipping the attachment would lose it silently.
 */
export async function ingestAttachments(
  raw: MailAttachment[],
  userId: string,
  emailId: string,
): Promise<AttachmentMeta[]> {
  const out: AttachmentMeta[] = [];
  let totalSize = 0;

  if (raw.length > MAX_ATTACHMENTS_PER_EMAIL) {
    console.warn(`[attachments] ${emailId}: dropped ${raw.length - MAX_ATTACHMENTS_PER_EMAIL} attachments (exceeded count limit)`);
  }

  for (const [idx, att] of raw.slice(0, MAX_ATTACHMENTS_PER_EMAIL).entries()) {
    if (!att.content) continue;
    const buffer = Buffer.isBuffer(att.content) ? att.content : Buffer.from(att.content as any);
    const size = buffer.byteLength;
    if (size > MAX_ATTACHMENT_SIZE_BYTES || totalSize + size > MAX_TOTAL_SIZE_BYTES) {
      console.warn(`[attachments] ${emailId}: skipped oversize attachment (${size} bytes)`);
      continue;
    }
    totalSize += size;

    const filename = sanitizeFilename(att.filename, idx);
    const declaredType = normalizeMimeType(att.contentType);
    const sniffedMime = await sniffMime(buffer);
    const contentType = sniffedMime ?? declaredType;
    const quarantineReason = await findThreat({ buffer, label: `${emailId}/${idx}`, filename, declaredType, sniffedMime });
    const quarantined = quarantineReason !== null;
    const contentId = att.cid ? att.cid.replace(/^<|>$/g, "") : null;
    const requestedInline = att.contentDisposition === "inline" || !!contentId;

    const key = s3Key(userId, emailId, idx);
    // The filename never reaches the key, so a sender can't influence paths.
    await s3.send(new PutObjectCommand({
      Bucket: S3_INBOUND_BUCKET,
      Key: key,
      Body: buffer,
      ContentType: contentType,
      ServerSideEncryption: "AES256",
    }));

    out.push({
      idx,
      filename,
      contentType,
      declaredType,
      size,
      contentId,
      isInline: requestedInline && !quarantined && INLINE_IMAGE_MIMES.has(contentType),
      s3Key: key,
      sha256: crypto.createHash("sha256").update(buffer).digest("hex"),
      quarantined,
      quarantineReason,
    });
  }
  return out;
}

// Undefined for plain text and many legitimate formats; callers fall back to
// the declared type.
async function sniffMime(buffer: Buffer): Promise<string | null> {
  try {
    return (await fileTypeFromBuffer(buffer))?.mime.toLowerCase() ?? null;
  } catch {
    return null;
  }
}
