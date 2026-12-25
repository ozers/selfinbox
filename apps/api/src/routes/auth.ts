import { Hono } from "hono";
import bcrypt from "bcryptjs";
import { SignJWT } from "jose";
import type { AppVariables } from "../lib/context.js";
import sql from "../db.js";
import { HttpError, readJson } from "../lib/http.js";
import { deleteStoredObjects, type StoredEmailRef } from "../lib/storage.js";
import { generateToken, hashToken, HOUR_MS } from "../lib/tokens.js";
import { track } from "../lib/track.js";
import { normalizeEmail } from "../lib/validate.js";
import { authMiddleware, getJwtSecret } from "../middleware/auth.js";
import { rateLimit } from "../middleware/rate-limit.js";
import { serializeUser } from "../serializers.js";
import { releaseIdentity } from "../services/domains.js";
import { sendPasswordResetMail, sendVerificationMail } from "../services/system-mail.js";

const auth = new Hono<{ Variables: AppVariables }>();

const BCRYPT_COST = 12;
const MIN_PASSWORD_LEN = 8;
const MAX_NAME_LEN = 200;
// Compared against when the account doesn't exist, so response time doesn't
// reveal which emails are registered.
const DUMMY_HASH = bcrypt.hashSync("no-such-account", BCRYPT_COST);

const QUARTER_HOUR_MS = HOUR_MS / 4;
const loginLimit = rateLimit({ scope: "login", windowMs: QUARTER_HOUR_MS, max: 8 });
const registerLimit = rateLimit({ scope: "register", windowMs: HOUR_MS, max: 5 });
const forgotLimit = rateLimit({ scope: "forgot-password", windowMs: HOUR_MS, max: 5 });
const resetLimit = rateLimit({ scope: "reset-password", windowMs: HOUR_MS, max: 10 });
const verifyEmailLimit = rateLimit({ scope: "verify-email", windowMs: QUARTER_HOUR_MS, max: 20 });
const resendVerifyLimit = rateLimit({ scope: "resend-verification", windowMs: HOUR_MS, max: 3, key: (c) => c.get("userId") });
// A stolen session must not be able to brute-force the password behind it.
const passwordCheckLimit = rateLimit({ scope: "password-check", windowMs: QUARTER_HOUR_MS, max: 10, key: (c) => c.get("userId") });

function createSessionToken(userId: string, tokenVersion: number): Promise<string> {
  return new SignJWT({ sub: userId, ver: tokenVersion })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("7d")
    .sign(getJwtSecret());
}

function requirePassword(value: unknown): string {
  if (typeof value !== "string") throw new HttpError(400, "Password is required");
  if (value.length < MIN_PASSWORD_LEN) throw new HttpError(400, `Password must be at least ${MIN_PASSWORD_LEN} characters`);
  if (value.length > 256) throw new HttpError(400, "Password is too long");
  return value;
}

function requireEmail(value: unknown): string {
  const email = normalizeEmail(value);
  if (!email) throw new HttpError(400, "Invalid email address");
  return email;
}

function requireName(value: unknown): string {
  const name = typeof value === "string" ? value.trim() : "";
  if (!name || name.length > MAX_NAME_LEN) throw new HttpError(400, "Name is required");
  return name;
}

/** Re-authenticate a signed-in user. 400, not 401: the session itself is still valid. */
async function requireCurrentPassword(userId: string, password: unknown): Promise<void> {
  if (typeof password !== "string" || !password) throw new HttpError(400, "Current password is required");
  const [row] = await sql`SELECT password_hash FROM users WHERE id = ${userId}`;
  if (!row || !(await bcrypt.compare(password, row.password_hash))) {
    throw new HttpError(400, "Current password is incorrect");
  }
}

/** Issue a single-use token, replacing any earlier one of the same type. */
async function issueEmailToken(userId: string, type: "verify" | "reset", ttlMs: number): Promise<string> {
  const { raw, hash } = generateToken();
  await sql.begin(async (tx) => {
    await tx`DELETE FROM email_tokens WHERE user_id = ${userId} AND type = ${type}`;
    await tx`
      INSERT INTO email_tokens (id, user_id, token_hash, type, expires_at)
      VALUES (${crypto.randomUUID()}, ${userId}, ${hash}, ${type}, ${new Date(Date.now() + ttlMs)})
    `;
  });
  return raw;
}

async function startEmailVerification(userId: string, email: string): Promise<void> {
  await sendVerificationMail(email, await issueEmailToken(userId, "verify", 24 * HOUR_MS));
}

function logMailFailure(context: string) {
  return (err: Error) => console.error(`[auth] ${context} mail failed:`, err.message);
}

const registrationEnabled = () => process.env.REGISTRATION_ENABLED === "true";

// Lets the login page offer sign-up only where it works.
auth.get("/config", (c) => c.json({ registrationEnabled: registrationEnabled() }));

auth.post("/register", registerLimit, async (c) => {
  if (!registrationEnabled()) {
    throw new HttpError(403, "Registration is currently closed.");
  }
  const body = await readJson(c);
  const name = requireName(body.name);
  const email = requireEmail(body.email);
  const passwordHash = await bcrypt.hash(requirePassword(body.password), BCRYPT_COST);

  const [user] = await sql`
    INSERT INTO users (id, name, email, password_hash, is_operator)
    VALUES (${crypto.randomUUID()}, ${name}, ${email}, ${passwordHash}, NOT EXISTS (SELECT 1 FROM users))
    ON CONFLICT (email) DO NOTHING
    RETURNING *
  `;
  if (!user) throw new HttpError(409, "Email already registered");

  track("signup", { method: "password" }, user.id);
  // Not awaited: the account exists either way, and the app offers a resend.
  startEmailVerification(user.id, email).catch(logMailFailure("verification"));
  return c.json({ token: await createSessionToken(user.id, user.token_version), user: serializeUser(user) }, 201);
});

auth.post("/login", loginLimit, async (c) => {
  const { email, password } = await readJson(c);
  if (typeof email !== "string" || typeof password !== "string" || !email || !password) {
    throw new HttpError(400, "Email and password are required");
  }
  // Compared case-insensitively: create-user.mjs used to store addresses as typed.
  const [user] = await sql`SELECT * FROM users WHERE LOWER(email) = ${email.trim().toLowerCase()}`;
  const valid = await bcrypt.compare(password, user?.password_hash ?? DUMMY_HASH);
  if (!user || !valid) throw new HttpError(401, "Invalid email or password");
  return c.json({ token: await createSessionToken(user.id, user.token_version), user: serializeUser(user) });
});

auth.get("/me", authMiddleware, (c) => c.json(serializeUser(c.get("user"))));

auth.put("/me", authMiddleware, passwordCheckLimit, async (c) => {
  const user = c.get("user");
  const body = await readJson(c);
  const name = body.name === undefined ? user.name : requireName(body.name);
  const email = body.email === undefined ? user.email : requireEmail(body.email);

  if (email === user.email.toLowerCase()) {
    const [updated] = await sql`UPDATE users SET name = ${name} WHERE id = ${user.id} RETURNING *`;
    return c.json(serializeUser(updated));
  }

  // The email is the recovery channel. A stolen session alone must not be
  // enough to move it and lock the owner out.
  await requireCurrentPassword(user.id, body.currentPassword);
  const [taken] = await sql`SELECT 1 FROM users WHERE LOWER(email) = ${email} AND id != ${user.id}`;
  if (taken) throw new HttpError(409, "Email already in use");

  const [updated] = await sql`
    UPDATE users SET name = ${name}, email = ${email}, email_verified_at = NULL, token_version = token_version + 1
    WHERE id = ${user.id} RETURNING *
  `;
  c.header("X-New-Token", await createSessionToken(user.id, updated!.token_version));
  startEmailVerification(user.id, email).catch(logMailFailure("verification"));
  return c.json(serializeUser(updated));
});

auth.put("/password", authMiddleware, passwordCheckLimit, async (c) => {
  const userId = c.get("userId");
  const body = await readJson(c);
  const newPassword = requirePassword(body.newPassword);
  await requireCurrentPassword(userId, body.currentPassword);

  // Signs out every other session; this one continues with the new token.
  const [updated] = await sql`
    UPDATE users SET password_hash = ${await bcrypt.hash(newPassword, BCRYPT_COST)}, token_version = token_version + 1
    WHERE id = ${userId} RETURNING token_version
  `;
  c.header("X-New-Token", await createSessionToken(userId, updated!.token_version));
  return c.json({ message: "Password updated" });
});

auth.delete("/me", authMiddleware, passwordCheckLimit, async (c) => {
  const userId = c.get("userId");
  await requireCurrentPassword(userId, (await readJson(c)).currentPassword);

  const { emails, domains } = await sql.begin(async (tx) => {
    const emails = await tx<StoredEmailRef[]>`
      DELETE FROM emails WHERE user_id = ${userId} RETURNING id, user_id, s3_key, attachments_meta
    `;
    const domains = await tx`DELETE FROM domains WHERE user_id = ${userId} RETURNING domain, status`;
    await tx`DELETE FROM users WHERE id = ${userId}`;
    return { emails: [...emails], domains: [...domains] };
  });
  for (const domain of domains) await releaseIdentity(domain as any);
  void deleteStoredObjects(emails).catch((err) => console.error("[auth] S3 cleanup failed:", err));
  return c.json({ message: "Account deleted" });
});

auth.post("/forgot-password", forgotLimit, async (c) => {
  const email = requireEmail((await readJson(c)).email);
  const [user] = await sql`SELECT id, email FROM users WHERE LOWER(email) = ${email}`;
  if (user) {
    issueEmailToken(user.id, "reset", HOUR_MS)
      .then((token) => sendPasswordResetMail(user.email, token))
      .catch(logMailFailure("password reset"));
  }
  // Same answer either way, so this can't be used to probe for accounts.
  return c.json({ message: "If an account exists, a reset link has been sent." });
});

auth.post("/reset-password", resetLimit, async (c) => {
  const { token, newPassword } = await readJson(c);
  if (typeof token !== "string" || !token) throw new HttpError(400, "Token is required");
  const passwordHash = await bcrypt.hash(requirePassword(newPassword), BCRYPT_COST);

  const done = await sql.begin(async (tx) => {
    const userId = await consumeEmailToken(tx, token, "reset");
    if (!userId) return false;
    await tx`UPDATE users SET password_hash = ${passwordHash}, token_version = token_version + 1 WHERE id = ${userId}`;
    return true;
  });
  if (!done) throw new HttpError(400, "This reset link is invalid or has expired.");
  return c.json({ message: "Password reset successfully" });
});

auth.post("/verify-email", verifyEmailLimit, async (c) => {
  const { token } = await readJson(c);
  if (typeof token !== "string" || !token) throw new HttpError(400, "Token is required");

  const done = await sql.begin(async (tx) => {
    const userId = await consumeEmailToken(tx, token, "verify");
    if (!userId) return false;
    await tx`UPDATE users SET email_verified_at = NOW() WHERE id = ${userId}`;
    return true;
  });
  if (!done) throw new HttpError(400, "This verification link is invalid or has expired.");
  return c.json({ message: "Email verified" });
});

/** Atomically mark a token used, so two concurrent requests can't both spend it. */
async function consumeEmailToken(tx: any, token: string, type: string): Promise<string | null> {
  const [record] = await tx`
    UPDATE email_tokens SET used_at = NOW()
    WHERE token_hash = ${hashToken(token)} AND type = ${type} AND used_at IS NULL AND expires_at > NOW()
    RETURNING user_id
  `;
  return record?.user_id ?? null;
}

auth.post("/resend-verification", authMiddleware, resendVerifyLimit, async (c) => {
  const user = c.get("user");
  if (user.email_verified_at) throw new HttpError(400, "Email already verified");
  // Awaited, unlike the other system mails: the user is waiting on this one.
  try {
    await startEmailVerification(user.id, user.email);
  } catch (err) {
    logMailFailure("verification")(err as Error);
    throw new HttpError(502, "Couldn't send the verification email. Check that FROM_EMAIL is verified in SES.");
  }
  return c.json({ message: "Verification email sent" });
});

export default auth;
