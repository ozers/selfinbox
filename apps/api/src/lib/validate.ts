const EMAIL_RE = /^[^\s@<>,;:"()[\]\\]+@[^\s@<>,;:"()[\]\\]+\.[^\s@<>,;:"()[\]\\]+$/;
const LOCAL_PART_RE = /^[a-z0-9](?:[a-z0-9._+-]{0,62}[a-z0-9])?$/;
const DOMAIN_LABEL_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

// Control chars plus the bidi overrides/isolates used to disguise text
// ("exe.doc" rendered backwards, spoofed sender names).
// eslint-disable-next-line no-control-regex
const UNSAFE_CHARS_RE = /[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g;

export function stripUnsafeChars(value: string): string {
  return value.replace(UNSAFE_CHARS_RE, "");
}

/** Lower-cased, trimmed address, or null when it isn't a plain mailbox. */
export function normalizeEmail(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const email = value.trim().toLowerCase();
  return email.length <= 254 && EMAIL_RE.test(email) ? email : null;
}

export function normalizeDomain(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const domain = value.trim().toLowerCase().replace(/\.$/, "");
  const labels = domain.split(".");
  if (domain.length > 253 || labels.length < 2) return null;
  if (!labels.every((label) => DOMAIN_LABEL_RE.test(label))) return null;
  // An all-numeric TLD means this is an IP address, not a domain.
  return /^\d+$/.test(labels[labels.length - 1]!) ? null : domain;
}

export function normalizeLocalPart(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const local = value.trim().toLowerCase();
  return LOCAL_PART_RE.test(local) && !local.includes("..") ? local : null;
}

/**
 * Strip RFC 5322 mailbox-syntax specials from a display name before it reaches
 * a From header. Otherwise `Bank <security@bank.com>` as a display name makes
 * lenient mail clients render the spoofed address.
 */
export function sanitizeDisplayName(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const name = stripUnsafeChars(value.normalize("NFKC"))
    .replace(/[<>"\\;,()[\]:@]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return name ? name.slice(0, 100) : null;
}

export function domainOf(address: string): string {
  return address.slice(address.lastIndexOf("@") + 1).toLowerCase();
}
