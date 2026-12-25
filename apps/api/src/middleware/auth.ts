import { Context, Next } from "hono";
import { jwtVerify } from "jose";
import sql from "../db.js";
import type { AppVariables, SessionUser } from "../lib/context.js";

const JWT_SECRET = process.env.JWT_SECRET || "";

// Fail loudly at module load. Both dev and prod require a real secret —
// the previous fallback ("selfinbox-dev-secret-do-not-use-in-prod") was a
// foot-gun: any code path that bypassed the boot guard would silently
// sign with a hardcoded value. There is no safe default here.
if (!JWT_SECRET) {
  throw new Error("[auth] JWT_SECRET environment variable is required");
}

if (JWT_SECRET.length < 32) {
  throw new Error("[auth] JWT_SECRET must be at least 32 characters");
}

// The .env.example placeholder is 33 chars, so it sails past the length
// check above — but it's published in the repo, so anyone could forge tokens
// against a deploy still using it. Reject it explicitly. (The Node bootstrap
// generates a real secret; the Docker path must set one — see docs.)
if (JWT_SECRET === "change-me-to-a-long-random-string") {
  throw new Error(
    "[auth] JWT_SECRET is still the .env.example placeholder — generate a real one: openssl rand -base64 48",
  );
}

const ENCODED_SECRET = new TextEncoder().encode(JWT_SECRET);

export function getJwtSecret() {
  return ENCODED_SECRET;
}

export async function authMiddleware(c: Context<{ Variables: AppVariables }>, next: Next) {
  const authHeader = c.req.header("Authorization");
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return c.json({ error: "Unauthorized" }, 401);
  }

  let userId: string;
  let tokenVersion: number;
  try {
    const { payload } = await jwtVerify(authHeader.slice(7), getJwtSecret(), { algorithms: ["HS256"] });
    // OAuth state tokens share this secret but carry no subject.
    if (!payload.sub) throw new Error("token has no subject");
    userId = payload.sub;
    tokenVersion = typeof payload.ver === "number" ? payload.ver : 0;
  } catch {
    return c.json({ error: "Invalid token" }, 401);
  }

  // Outside the try: a database hiccup must surface as a 500, not as a 401 that
  // signs the user out.
  const [user] = await sql`
    SELECT id, name, email, email_verified_at, suspended_at, created_at, token_version
    FROM users WHERE id = ${userId}
  `;
  // token_version is bumped on every credential change, so a stolen token
  // can't outlive the user's recovery.
  if (!user || (user.token_version ?? 0) !== tokenVersion) {
    return c.json({ error: "Invalid token" }, 401);
  }

  c.set("user", user as unknown as SessionUser);
  c.set("userId", userId);
  await next();
}
