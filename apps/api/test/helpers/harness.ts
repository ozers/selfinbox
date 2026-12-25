// Shared setup for the integration tests: the real app and a real Postgres, with
// AWS replaced at the client's send(). Import this before anything from src/.
import { randomUUID } from "node:crypto";
import { validateHeaderValue } from "node:http";
import postgres from "postgres";

const adminUrl = process.env.TEST_DATABASE_URL;
export const skip = adminUrl ? false : "TEST_DATABASE_URL is not set";

export const TOPIC = "arn:aws:sns:eu-west-1:111111111111:selfinbox";

Object.assign(process.env, {
  JWT_SECRET: "test-secret-test-secret-test-secret-1234",
  REGISTRATION_ENABLED: "true",
  FROM_EMAIL: "noreply@system.test",
  APP_URL: "https://app.test",
  AWS_REGION: "eu-west-1",
  AWS_ACCESS_KEY_ID: "test",
  AWS_SECRET_ACCESS_KEY: "test",
  S3_INBOUND_BUCKET: "bucket",
  SNS_ALLOWED_TOPIC_ARNS: TOPIC,
  SNS_FEEDBACK_TOPIC_ARN: TOPIC,
  // One client IP per request, so IP limits don't bleed between tests.
  TRUST_PROXY: "1",
});

export interface Sent { id: string; raw: string; to: string[] }

export async function startHarness() {
  // A private database per test file, so files can run in parallel.
  const database = `selfinbox_${randomUUID().replaceAll("-", "")}`;
  const admin = postgres(adminUrl!, { max: 1, onnotice: () => {} });
  await admin.unsafe(`CREATE DATABASE ${database}`);
  const url = new URL(adminUrl!);
  url.pathname = `/${database}`;
  process.env.DATABASE_URL = url.toString();

  const { default: sql, initDb } = await import("../../src/db.js");
  const { ses, s3 } = await import("../../src/lib/aws.js");
  const { default: app } = await import("../../src/app.js");
  await initDb();
  await initDb(); // the schema has to be re-runnable: it executes on every boot

  const sent: Sent[] = [];
  const objects = new Map<string, Buffer>();
  const sesCalls: { name: string; input: any }[] = [];
  const failures: { send: Error | null } = { send: null };

  (ses as any).send = async (command: any) => {
    const { name } = command.constructor;
    sesCalls.push({ name, input: command.input });
    switch (name) {
      case "SendRawEmailCommand": {
        if (failures.send) throw failures.send;
        const id = `ses-${sent.length + 1}`;
        sent.push({ id, raw: Buffer.from(command.input.RawMessage.Data).toString(), to: command.input.Destinations });
        return { MessageId: id };
      }
      case "VerifyDomainIdentityCommand": return { VerificationToken: "token" };
      case "VerifyDomainDkimCommand": return { DkimTokens: ["k1", "k2", "k3"] };
      default: return {};
    }
  };
  (s3 as any).send = async (command: any) => {
    const key = command.input.Key;
    switch (command.constructor.name) {
      case "PutObjectCommand":
        // The real client throws on characters a header can't carry.
        validateHeaderValue("content-type", command.input.ContentType);
        objects.set(key, Buffer.from(command.input.Body)); return {};
      case "DeleteObjectCommand": objects.delete(key); return {};
      default: {
        const body = objects.get(key);
        if (!body) throw new Error(`NoSuchKey ${key}`);
        return { Body: { transformToByteArray: async () => new Uint8Array(body) } };
      }
    }
  };

  let ip = 0;
  async function request(method: string, path: string, options: { token?: string; body?: unknown; raw?: string } = {}) {
    const res = await app.request(path, {
      method,
      headers: {
        "x-forwarded-for": `10.0.${ip >> 8}.${ip++ & 255}`,
        "content-type": "application/json",
        ...(options.token ? { authorization: `Bearer ${options.token}` } : {}),
      },
      body: options.raw ?? (options.body === undefined ? undefined : JSON.stringify(options.body)),
    });
    const text = await res.text();
    let json: any = null;
    try { json = JSON.parse(text); } catch { /* not JSON */ }
    return { status: res.status, json, text, headers: res.headers };
  }

  async function createUser(email: string, { verified = true } = {}) {
    const res = await request("POST", "/api/auth/register", { body: { name: "Test", email, password: "password-1" } });
    if (verified) await sql`UPDATE users SET email_verified_at = NOW() WHERE id = ${res.json.user.id}`;
    return { id: res.json.user.id as string, token: res.json.token as string };
  }

  async function createActiveDomain(userId: string, domain: string, addresses: Record<string, unknown>[] = []) {
    const id = randomUUID();
    await sql`INSERT INTO domains (id, user_id, domain, status) VALUES (${id}, ${userId}, ${domain}, 'active')`;
    for (const address of addresses) await sql`INSERT INTO email_addresses ${sql({ id: randomUUID(), domain_id: id, ...address } as any)}`;
    return id;
  }

  async function stop() {
    await sql.end();
    await admin.unsafe(`DROP DATABASE ${database} WITH (FORCE)`);
    await admin.end();
  }

  return { sql, initDb, app, sent, objects, sesCalls, failures, request, createUser, createActiveDomain, stop };
}

