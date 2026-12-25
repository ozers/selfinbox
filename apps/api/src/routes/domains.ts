import crypto from "node:crypto";
import { Hono, type Context } from "hono";
import type { AppVariables } from "../lib/context.js";
import sql from "../db.js";
import { createCloudflareDnsRecords } from "../lib/cloudflare-dns.js";
import { smtpRelay } from "../lib/config.js";
import { HttpError, readJson } from "../lib/http.js";
import { isOperator } from "../lib/operator.js";
import { deleteStoredObjects, type StoredEmailRef } from "../lib/storage.js";
import { generateToken, hashToken, HOUR_MS } from "../lib/tokens.js";
import { track } from "../lib/track.js";
import { normalizeDomain, normalizeEmail, normalizeLocalPart, sanitizeDisplayName } from "../lib/validate.js";
import { authMiddleware } from "../middleware/auth.js";
import { rateLimit } from "../middleware/rate-limit.js";
import { serializeAddress, serializeDomain, serializeSmtp } from "../serializers.js";
import { checkDomain, createDomain, releaseIdentity, rotateSmtpCredentials } from "../services/domains.js";
import { sendForwardingConfirmationMail } from "../services/system-mail.js";

type AppContext = Context<{ Variables: AppVariables }>;

const domains = new Hono<{ Variables: AppVariables }>();

// ── Forwarding confirmation (public: opened from an email, no session) ───────

const confirmLimit = rateLimit({ scope: "confirm-forwarding", windowMs: HOUR_MS, max: 30 });

domains.post("/forwarding/confirm", confirmLimit, async (c) => {
  const { token } = await readJson(c);
  if (typeof token !== "string" || !token) throw new HttpError(400, "Token is required");

  // Matching on target_email means a link issued for a previous destination
  // can't confirm the current one.
  const confirmed = await sql.begin(async (tx) => {
    const [record] = await tx`
      UPDATE forwarding_tokens SET used_at = NOW()
      WHERE token_hash = ${hashToken(token)} AND used_at IS NULL AND expires_at > NOW()
      RETURNING address_id, target_email
    `;
    if (!record) return null;
    const [address] = await tx`
      UPDATE email_addresses SET forwarding_verified_at = NOW()
      WHERE id = ${record.address_id} AND forwarding_to = ${record.target_email}
      RETURNING address
    `;
    return address ?? null;
  });
  if (!confirmed) throw new HttpError(400, "This link is invalid, expired, or already used.");
  return c.json({ address: confirmed.address });
});

// Links in mails sent before the confirmation page existed point here.
domains.get("/forwarding/confirm", (c) =>
  c.redirect(`/confirm-forwarding?token=${encodeURIComponent(c.req.query("token") ?? "")}`),
);

domains.use("*", authMiddleware);

const resendLimit = rateLimit({
  scope: "resend-forwarding",
  windowMs: HOUR_MS,
  max: 10,
  key: (c) => c.get("userId"),
});

async function startForwardingVerification(addressId: string, target: string, source: string): Promise<void> {
  const { raw, hash } = generateToken();
  await sql.begin(async (tx) => {
    await tx`DELETE FROM forwarding_tokens WHERE address_id = ${addressId} AND used_at IS NULL`;
    await tx`
      INSERT INTO forwarding_tokens (id, address_id, target_email, token_hash, expires_at)
      VALUES (${crypto.randomUUID()}, ${addressId}, ${target}, ${hash}, ${new Date(Date.now() + 24 * HOUR_MS)})
    `;
  });
  await sendForwardingConfirmationMail(target, raw, source);
}

/** Same, for flows where the address itself was saved: report the failure without failing the request. */
async function tryForwardingVerification(addressId: string, target: string, source: string): Promise<boolean> {
  try {
    await startForwardingVerification(addressId, target, source);
    return true;
  } catch (err) {
    console.error("[domains] forwarding confirmation not sent:", (err as Error).message);
    return false;
  }
}

// ── Lookups, always scoped to the signed-in user ─────────────────────────────

async function requireDomain(c: AppContext) {
  const [domain] = await sql`SELECT * FROM domains WHERE id = ${c.req.param("id")!} AND user_id = ${c.get("userId")}`;
  if (!domain) throw new HttpError(404, "Domain not found");
  return domain;
}

async function requireAddress(c: AppContext) {
  const domain = await requireDomain(c);
  const [address] = await sql`
    SELECT * FROM email_addresses WHERE id = ${c.req.param("addressId")!} AND domain_id = ${domain.id}
  `;
  if (!address) throw new HttpError(404, "Address not found");
  return address;
}

async function loadDomains(userId: string, domainId?: string) {
  const rows = await sql`
    SELECT d.*,
      COALESCE((SELECT json_agg(a ORDER BY a.is_catchall, a.address) FROM email_addresses a WHERE a.domain_id = d.id), '[]') AS addresses,
      COALESCE((SELECT json_agg(r ORDER BY r.type DESC, r.name) FROM dns_records r WHERE r.domain_id = d.id), '[]') AS dns_records
    FROM domains d
    WHERE d.user_id = ${userId} ${domainId ? sql`AND d.id = ${domainId}` : sql``}
    ORDER BY d.created_at ASC
  `;
  const cloudflareAvailable = !!process.env.CLOUDFLARE_API_TOKEN && (await isOperator(userId));
  return rows.map((row) => serializeDomain(row, cloudflareAvailable));
}

// ── Domains ──────────────────────────────────────────────────────────────────

domains.get("/", async (c) => c.json(await loadDomains(c.get("userId"))));

domains.get("/:id", async (c) => {
  const [domain] = await loadDomains(c.get("userId"), c.req.param("id"));
  if (!domain) throw new HttpError(404, "Domain not found");
  return c.json(domain);
});

domains.post("/", async (c) => {
  const userId = c.get("userId");
  const user = c.get("user");
  if (!user.email_verified_at) throw new HttpError(403, "Please verify your email before adding a domain.");

  const name = normalizeDomain((await readJson(c)).domain);
  if (!name) throw new HttpError(400, "Enter a valid domain, e.g. yourdomain.com");

  // SES identity, MX and DNS are account-global, so a domain belongs to exactly
  // one user per instance.
  const [existing] = await sql`SELECT user_id FROM domains WHERE domain = ${name}`;
  if (existing) {
    throw new HttpError(409, existing.user_id === userId
      ? "Domain already added"
      : "This domain is already registered on this instance.");
  }

  let domainId: string;
  try {
    domainId = await createDomain(userId, name);
  } catch (err) {
    console.error(`[domains] adding ${name} failed:`, err);
    throw new HttpError(502, "Couldn't register the domain with AWS SES. Check the AWS credentials and server log.");
  }
  track("domain_created", {}, userId); // no domain name: PII-adjacent
  const [domain] = await loadDomains(userId, domainId);
  return c.json(domain, 201);
});

domains.post("/:id/verify", async (c) => {
  const domain = await requireDomain(c);
  await checkDomain(domain as any);
  const [updated] = await loadDomains(c.get("userId"), domain.id);
  return c.json(updated);
});

domains.delete("/:id", async (c) => {
  const domain = await requireDomain(c);
  const removed = await sql.begin(async (tx) => {
    const rows = await tx<StoredEmailRef[]>`
      DELETE FROM emails WHERE domain_id = ${domain.id} RETURNING id, user_id, s3_key, attachments_meta
    `;
    await tx`DELETE FROM domains WHERE id = ${domain.id}`;
    return [...rows];
  });
  await releaseIdentity(domain as any);
  // Thousands of objects can take a while; the user doesn't need to wait.
  void deleteStoredObjects(removed).catch((err) => console.error("[domains] S3 cleanup failed:", err));
  return c.json({ message: "Domain deleted" });
});

// Uses the operator's own Cloudflare token, so only the operator may trigger it.
// Anyone else could add the operator's domain and have this publish the records
// that hand it over.
domains.post("/:id/cloudflare/setup", async (c) => {
  const token = process.env.CLOUDFLARE_API_TOKEN;
  if (!token) throw new HttpError(503, "Cloudflare integration is not configured on this server");
  if (!(await isOperator(c.get("userId")))) {
    throw new HttpError(403, "Only the instance operator can use the server's Cloudflare token.");
  }
  const domain = await requireDomain(c);
  return c.json(await createCloudflareDnsRecords(token, domain.domain, domain.id));
});

// ── Addresses ────────────────────────────────────────────────────────────────

function parseForwardingTarget(value: unknown, ownAddress: string): string | null {
  if (value === undefined || value === null || value === "") return null;
  const target = normalizeEmail(value);
  if (!target) throw new HttpError(400, "Invalid forwarding email");
  if (target === ownAddress) throw new HttpError(400, "An address can't forward to itself");
  return target;
}

domains.post("/:id/addresses", async (c) => {
  const domain = await requireDomain(c);
  const body = await readJson(c);
  const isCatchall = body.isCatchall === true;
  const local = isCatchall ? "*" : normalizeLocalPart(body.prefix);
  if (!local) throw new HttpError(400, "Use letters, numbers, dots, hyphens, underscores or plus signs");

  const address = `${local}@${domain.domain}`;
  const forwardingTo = parseForwardingTarget(body.forwardingTo, address);
  const [taken] = await sql`SELECT 1 FROM email_addresses WHERE LOWER(address) = ${address}`;
  if (taken) throw new HttpError(409, isCatchall ? "Catch-all is already enabled" : `${address} already exists`);

  const [created] = await sql`
    INSERT INTO email_addresses (id, domain_id, address, forwarding_to, is_catchall, display_name)
    VALUES (${crypto.randomUUID()}, ${domain.id}, ${address}, ${forwardingTo}, ${isCatchall}, ${sanitizeDisplayName(body.displayName)})
    RETURNING *
  `;
  const confirmationSent = forwardingTo ? await tryForwardingVerification(created!.id, forwardingTo, address) : null;
  return c.json({ ...serializeAddress(created), confirmationSent }, 201);
});

domains.put("/:id/addresses/:addressId", async (c) => {
  const address = await requireAddress(c);
  const body = await readJson(c);

  const displayName = "displayName" in body ? sanitizeDisplayName(body.displayName) : address.display_name;
  const isActive = typeof body.isActive === "boolean" ? body.isActive : address.is_active;
  const forwardingTo = "forwardingTo" in body
    ? parseForwardingTarget(body.forwardingTo, address.address)
    : address.forwarding_to;
  // A new destination has to opt in itself.
  const targetChanged = forwardingTo !== address.forwarding_to;

  const [updated] = await sql`
    UPDATE email_addresses SET
      display_name = ${displayName}, is_active = ${isActive}, forwarding_to = ${forwardingTo},
      forwarding_verified_at = ${targetChanged ? null : address.forwarding_verified_at}
    WHERE id = ${address.id} RETURNING *
  `;
  const confirmationSent = targetChanged && forwardingTo
    ? await tryForwardingVerification(address.id, forwardingTo, address.address)
    : null;
  return c.json({ ...serializeAddress(updated), confirmationSent });
});

domains.post("/:id/addresses/:addressId/resend-confirmation", resendLimit, async (c) => {
  const address = await requireAddress(c);
  if (!address.forwarding_to || address.forwarding_verified_at) {
    throw new HttpError(400, "This address has no forwarding waiting for confirmation");
  }
  if (!(await tryForwardingVerification(address.id, address.forwarding_to, address.address))) {
    throw new HttpError(502, "Couldn't send the confirmation email. Check that FROM_EMAIL is verified in SES.");
  }
  return c.json({ message: "Confirmation email sent" });
});

domains.delete("/:id/addresses/:addressId", async (c) => {
  const address = await requireAddress(c);
  await sql`DELETE FROM email_addresses WHERE id = ${address.id}`;
  return c.json({ message: "Address deleted" });
});

// ── SMTP relay credentials (only with an operator-run relay, see config.ts) ──

function requireRelay(): void {
  if (!smtpRelay()) throw new HttpError(404, "SMTP access is not available on this server");
}

domains.get("/:id/smtp", async (c) => {
  requireRelay();
  const domain = await requireDomain(c);
  const [credentials] = await sql`SELECT * FROM smtp_credentials WHERE domain_id = ${domain.id}`;
  return c.json(serializeSmtp(domain.domain, !!credentials));
});

// The only response that ever contains the password.
domains.post("/:id/smtp/regenerate", async (c) => {
  requireRelay();
  const domain = await requireDomain(c);
  const password = await rotateSmtpCredentials(domain.id, domain.domain);
  return c.json({ ...serializeSmtp(domain.domain, true), password });
});

export default domains;
