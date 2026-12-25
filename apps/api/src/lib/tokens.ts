import { createHash, randomBytes } from "node:crypto";

export const HOUR_MS = 60 * 60 * 1000;

export function hashToken(raw: string): string {
  return createHash("sha256").update(raw).digest("hex");
}

/** Only the hash is stored; the raw value exists in the emailed link alone. */
export function generateToken(): { raw: string; hash: string } {
  const raw = randomBytes(32).toString("hex");
  return { raw, hash: hashToken(raw) };
}
