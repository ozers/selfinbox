import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { skip, startHarness } from "./helpers/harness.js";

let h: Awaited<ReturnType<typeof startHarness>>;
let operator: { id: string; token: string };

before(async () => {
  if (skip) return;
  h = await startHarness();
  operator = await h.createUser("operator@users.test"); // the first account
});
after(() => h?.stop());

async function mailedToken(to: string): Promise<string> {
  for (let i = 0; i < 100; i++) {
    const mail = h.sent.findLast((m) => m.to.includes(to));
    const token = mail && /token=3?D?([a-f0-9]{20,})/.exec(mail.raw.replace(/=\r\n/g, ""))?.[1];
    if (token) return token;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error(`no token mailed to ${to}`);
}

test("bad requests get JSON errors with the right status", { skip }, async () => {
  assert.equal((await h.request("POST", "/api/auth/login", { raw: "{oops" })).status, 400);
  const missing = await h.request("GET", "/api/nope");
  assert.equal(missing.status, 404);
  assert.equal(missing.json.error, "Not found");
  assert.equal((await h.request("GET", "/api/emails", { token: "garbage" })).status, 401);
  assert.equal((await h.request("POST", "/api/webhooks/ses/inbound", { body: { Type: "Notification" } })).status, 403);
});

test("email verification works once", { skip }, async () => {
  const user = await h.createUser("verify@users.test", { verified: false });
  assert.equal((await h.request("POST", "/api/domains", { token: user.token, body: { domain: "early.test" } })).status, 403);
  const token = await mailedToken("verify@users.test");
  assert.equal((await h.request("POST", "/api/auth/verify-email", { body: { token } })).status, 200);
  assert.equal((await h.request("POST", "/api/auth/verify-email", { body: { token } })).status, 400);
});

test("a wrong current password is a 400 and a password change ends other sessions", { skip }, async () => {
  const user = await h.createUser("password@users.test");
  const change = (currentPassword: string) =>
    h.request("PUT", "/api/auth/password", { token: user.token, body: { currentPassword, newPassword: "password-2" } });
  assert.equal((await change("wrong")).status, 400);
  const changed = await change("password-1");
  assert.equal(changed.status, 200);
  assert.equal((await h.request("GET", "/api/auth/me", { token: user.token })).status, 401);
  assert.equal((await h.request("GET", "/api/auth/me", { token: changed.headers.get("x-new-token")! })).status, 200);
  assert.equal((await h.request("POST", "/api/auth/login", { body: { email: "Password@Users.test", password: "password-2" } })).status, 200);
});

test("changing the email needs the password, changing the name doesn't", { skip }, async () => {
  const user = await h.createUser("profile@users.test");
  const put = (body: object) => h.request("PUT", "/api/auth/me", { token: user.token, body });
  assert.equal((await put({ name: "New", email: "profile@users.test" })).json.name, "New");
  assert.equal((await put({ email: "moved@users.test" })).status, 400);
  const moved = await put({ email: "moved@users.test", currentPassword: "password-1" });
  assert.equal(moved.json.emailVerifiedAt, null);
  assert.ok(moved.headers.get("x-new-token"));
});

test("a password reset link works once and unknown emails get the same answer", { skip }, async () => {
  await h.createUser("reset@users.test");
  const known = await h.request("POST", "/api/auth/forgot-password", { body: { email: "reset@users.test" } });
  const unknown = await h.request("POST", "/api/auth/forgot-password", { body: { email: "nobody@users.test" } });
  assert.deepEqual(known.json, unknown.json);
  let token = "";
  for (let i = 0; i < 100 && !token; i++) {
    const mail = h.sent.find((m) => m.to.includes("reset@users.test") && m.raw.includes("Reset your password"));
    token = /token=3?D?([a-f0-9]{20,})/.exec(mail?.raw.replace(/=\r\n/g, "") ?? "")?.[1] ?? "";
    if (!token) await new Promise((resolve) => setTimeout(resolve, 10));
  }
  const reset = () => h.request("POST", "/api/auth/reset-password", { body: { token, newPassword: "password-9" } });
  const results = await Promise.all([reset(), reset()]);
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 400]);
});

test("a domain belongs to one user, and only non-operators must prove ownership", { skip }, async () => {
  const user = await h.createUser("domain@users.test");
  const add = (token: string, domain: string) => h.request("POST", "/api/domains", { token, body: { domain } });
  const own = await add(operator.token, "operator.test");
  assert.equal(own.status, 201);
  assert.equal(own.json.dnsRecords.some((r: any) => r.name.startsWith("_selfinbox.")), false);

  const other = await add(user.token, "Tenant.test");
  assert.equal(other.json.domain, "tenant.test");
  assert.equal(other.json.smtpAvailable, false);
  assert.ok(other.json.dnsRecords.some((r: any) => r.name === "_selfinbox.tenant.test"));
  assert.equal((await add(user.token, "operator.test")).status, 409);
  assert.equal((await h.request("GET", `/api/domains/${own.json.id}`, { token: user.token })).status, 404);
  assert.equal((await h.request("GET", `/api/domains/${other.json.id}/smtp`, { token: user.token })).status, 404);

  process.env.CLOUDFLARE_API_TOKEN = "operator-token";
  const cf = await h.request("POST", `/api/domains/${other.json.id}/cloudflare/setup`, { token: user.token });
  delete process.env.CLOUDFLARE_API_TOKEN;
  assert.equal(cf.status, 403);

  // Never active, so the SES identity may be someone else's and has to stay.
  await h.request("DELETE", `/api/domains/${other.json.id}`, { token: user.token });
  assert.equal(h.sesCalls.some((c) => c.name === "DeleteIdentityCommand"), false);
});

test("forwarding starts only after the destination confirms, and again after a change", { skip }, async () => {
  const user = await h.createUser("fwd@users.test");
  const domainId = await h.createActiveDomain(user.id, "fwd.test");
  const base = `/api/domains/${domainId}/addresses`;
  const created = await h.request("POST", base, { token: user.token, body: { prefix: "Hello", forwardingTo: "dest@else.test" } });
  assert.equal(created.status, 201);
  assert.equal(created.json.address, "hello@fwd.test");
  assert.equal(created.json.confirmationSent, true);
  assert.equal(created.json.forwardingVerifiedAt, null);
  assert.equal((await h.request("POST", base, { token: user.token, body: { prefix: "hello" } })).status, 409);
  assert.equal((await h.request("POST", base, { token: user.token, body: { prefix: "*" } })).status, 400);

  const oldToken = await mailedToken("dest@else.test");
  const path = `${base}/${created.json.id}`;
  await h.request("PUT", path, { token: user.token, body: { forwardingTo: "new@else.test" } });
  assert.equal((await h.request("POST", "/api/domains/forwarding/confirm", { body: { token: oldToken } })).status, 400);
  const token = await mailedToken("new@else.test");
  assert.equal((await h.request("POST", "/api/domains/forwarding/confirm", { body: { token } })).json.address, "hello@fwd.test");

  const paused = await h.request("PUT", path, { token: user.token, body: { isActive: false, displayName: "Hi" } });
  assert.equal(paused.json.isActive, false);
  assert.ok(paused.json.forwardingVerifiedAt);
  assert.equal((await h.request("POST", `${path}/resend-confirmation`, { token: user.token })).status, 400);
});

test("deleting the account needs the password and removes everything", { skip }, async () => {
  const user = await h.createUser("delete@users.test");
  const domainId = await h.createActiveDomain(user.id, "delete.test", [{ address: "me@delete.test" }]);
  h.objects.set("incoming/del", Buffer.from("raw"));
  await h.sql`
    INSERT INTO emails (id, user_id, domain_id, address, direction, from_addr, to_addrs, subject, s3_key)
    VALUES ('del', ${user.id}, ${domainId}, 'me@delete.test', 'inbound', 'a@x.test', '[]', 's', 'incoming/del')
  `;
  const remove = (body: object) => h.request("DELETE", "/api/auth/me", { token: user.token, body });
  assert.equal((await remove({})).status, 400);
  assert.equal((await remove({ currentPassword: "password-1" })).status, 200);
  assert.equal((await h.sql`SELECT 1 FROM domains WHERE user_id = ${user.id}`).length, 0);
  await new Promise((resolve) => setTimeout(resolve, 100));
  assert.equal(h.objects.has("incoming/del"), false);
});

test("nobody inherits the operator role when that account is deleted", { skip }, async () => {
  const next = await h.createUser("next@users.test");
  assert.equal((await h.request("DELETE", "/api/auth/me", { token: operator.token, body: { currentPassword: "password-1" } })).status, 200);
  await h.initDb(); // a reboot must not promote anyone either
  const added = await h.request("POST", "/api/domains", { token: next.token, body: { domain: "next.test" } });
  assert.ok(added.json.dnsRecords.some((r: any) => r.name === "_selfinbox.next.test"));
  assert.equal((await h.sql`SELECT 1 FROM users WHERE is_operator`).length, 0);
});
