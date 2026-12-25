import sql from "../db.js";
import { HttpError } from "./http.js";

const CF_API = "https://api.cloudflare.com/client/v4";
const ALREADY_EXISTS = new Set([81053, 81057, 81058]);

interface CloudflareResponse<T> {
  success: boolean;
  result?: T;
  errors?: { code: number; message: string }[];
}

export interface CloudflareResult {
  created: number;
  skipped: number;
  /** Records that need the user's attention, e.g. an SPF record to merge by hand. */
  failed: string[];
}

async function cfFetch<T>(token: string, path: string, init?: RequestInit): Promise<CloudflareResponse<T>> {
  const res = await fetch(`${CF_API}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
  });
  return (await res.json()) as CloudflareResponse<T>;
}

/** Find the zone that holds a domain, walking up so mail.example.com finds example.com. */
async function findZone(token: string, domain: string): Promise<string> {
  const labels = domain.split(".");
  for (let i = 0; i <= labels.length - 2; i++) {
    const name = labels.slice(i).join(".");
    const zones = await cfFetch<{ id: string }[]>(token, `/zones?name=${encodeURIComponent(name)}`);
    if (zones.result?.[0]) return zones.result[0].id;
  }
  throw new HttpError(
    400,
    "Domain not found in Cloudflare. Make sure it's added to your account and the token has Zone:DNS:Edit permission.",
  );
}

function toPayload(rec: { type: string; name: string; value: string }) {
  if (rec.type === "MX") {
    const [priority, content] = rec.value.split(" ");
    return { type: "MX", name: rec.name, content, priority: Number(priority), ttl: 1 };
  }
  return { type: rec.type, name: rec.name, content: rec.value, ttl: 1, ...(rec.type === "CNAME" ? { proxied: false } : {}) };
}

/** SPF and DMARC allow one record per name; adding a second breaks both. */
async function hasConflictingPolicy(token: string, zoneId: string, rec: { name: string; value: string }): Promise<boolean> {
  const version = /^v=(spf1|DMARC1)\b/i.exec(rec.value)?.[0];
  if (!version) return false;
  const existing = await cfFetch<{ content: string }[]>(
    token,
    `/zones/${zoneId}/dns_records?type=TXT&name=${encodeURIComponent(rec.name)}`,
  );
  return (existing.result ?? []).some((r) => r.content.replace(/^"/, "").toLowerCase().startsWith(version.toLowerCase()));
}

export async function createCloudflareDnsRecords(token: string, domain: string, domainId: string): Promise<CloudflareResult> {
  const records = await sql<{ type: string; name: string; value: string }[]>`
    SELECT type, name, value FROM dns_records WHERE domain_id = ${domainId}
  `;
  const zoneId = await findZone(token, domain);
  const result: CloudflareResult = { created: 0, skipped: 0, failed: [] };

  for (const rec of records) {
    if (await hasConflictingPolicy(token, zoneId, rec)) {
      // An existing DMARC policy is fine as is; SPF has to include SES.
      if (/^v=spf1/i.test(rec.value)) result.failed.push(`${rec.name}: SPF record exists — make sure it contains include:amazonses.com`);
      else result.skipped++;
      continue;
    }
    const response = await cfFetch(token, `/zones/${zoneId}/dns_records`, {
      method: "POST",
      body: JSON.stringify(toPayload(rec)),
    });
    if (response.success) result.created++;
    else if (response.errors?.some((e) => ALREADY_EXISTS.has(e.code))) result.skipped++;
    else result.failed.push(`${rec.type} ${rec.name}: ${response.errors?.[0]?.message ?? "unknown error"}`);
  }
  return result;
}
