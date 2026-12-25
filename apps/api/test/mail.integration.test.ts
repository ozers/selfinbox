import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { skip, startHarness } from "./helpers/harness.js";

let h: Awaited<ReturnType<typeof startHarness>>;
let handleInbound: (message: any) => Promise<void>;
let handleDelivery: (message: any) => Promise<void>;

before(async () => {
  if (skip) return;
  h = await startHarness();
  ({ handleInboundNotification: handleInbound } = await import("../src/services/inbound.js"));
  ({ handleDeliveryNotification: handleDelivery } = await import("../src/services/delivery.js"));
});
after(() => h?.stop());

const PASS = { status: "PASS" };

function receive(id: string, recipient: string, overrides: Record<string, unknown> = {}) {
  return handleInbound({
    notificationType: "Received",
    mail: { messageId: id },
    receipt: {
      recipients: [recipient], spamVerdict: PASS, virusVerdict: PASS, spfVerdict: PASS, dkimVerdict: PASS, dmarcVerdict: PASS,
      action: { type: "S3", objectKey: `incoming/${id}` }, ...overrides,
    },
  });
}

function putRaw(id: string, { subject = "Hi", extraHeaders = "", attachment = "", attachmentType = "text/plain" } = {}) {
  const boundary = "b1";
  const parts = [`--${boundary}\r\nContent-Type: text/plain; charset=utf-8\r\n\r\nbody of ${id}\r\n`];
  if (attachment) parts.push(`--${boundary}\r\nContent-Type: ${attachmentType}\r\nContent-Disposition: attachment; filename="note.txt"\r\n\r\n${attachment}\r\n`);
  h.objects.set(`incoming/${id}`, Buffer.from(
    `From: Alice <alice@sender.test>\r\nTo: x@y.test\r\nSubject: ${subject}\r\nMessage-ID: <${id}@sender.test>\r\n${extraHeaders}` +
    `MIME-Version: 1.0\r\nContent-Type: multipart/mixed; boundary=${boundary}\r\n\r\n${parts.join("")}--${boundary}--\r\n`,
  ));
}

// Registering mails a verification link in the background, so count only relays.
const forwards = () => h.sent.filter((mail) => mail.to.includes("dest@else.test"));
const lastFrom = (address: string) => h.sent.findLast((mail) => mail.raw.includes(`<${address}>`) || mail.raw.includes(`From: ${address}`))!;

const list = (token: string, query = "") => h.request("GET", `/api/emails${query}`, { token });

test("inbound mail is stored once, forwarded with its attachment, and tracked", { skip }, async () => {
  const user = await h.createUser("forward@users.test");
  await h.createActiveDomain(user.id, "forward.test", [
    { address: "me@forward.test", forwarding_to: "dest@else.test", forwarding_verified_at: new Date() },
  ]);
  putRaw("fwd1", { attachment: "attached text" });
  const before = forwards().length;
  await receive("fwd1", "Me@forward.test");
  await receive("fwd1", "me@forward.test"); // SNS redelivery

  const { json } = await list(user.token);
  assert.equal(json.emails.length, 1);
  assert.equal(json.emails[0].attachmentCount, 1);
  assert.equal(json.emails[0].fromName, "Alice");
  assert.equal(json.emails[0].bodyText, undefined);
  assert.equal(json.emails[0].forwardStatus, "forwarded");

  assert.equal(forwards().length, before + 1);
  const forwarded = forwards().at(-1)!;
  assert.match(forwarded.raw, /^Reply-To: alice@sender\.test/m);
  assert.match(forwarded.raw, /note\.txt/);

  // The destination rejects it: shown on the email, and forwarding stops.
  await handleDelivery({
    notificationType: "Bounce", mail: { messageId: forwarded.id },
    bounce: { bounceType: "Permanent", feedbackId: "fb-fwd", bouncedRecipients: [{ emailAddress: "Dest@else.test", diagnosticCode: "550 no such user" }] },
  });
  const detail = await h.request("GET", `/api/emails/${json.emails[0].id}`, { token: user.token });
  assert.equal(detail.json.forwardStatus, "failed");
  assert.match(detail.json.forwardDetail, /550/);
  const [address] = await h.sql`SELECT forwarding_verified_at FROM email_addresses WHERE address = 'me@forward.test'`;
  assert.equal(address!.forwarding_verified_at, null);
});

test("spam is filed separately and never forwarded", { skip }, async () => {
  const user = await h.createUser("spam@users.test");
  await h.createActiveDomain(user.id, "spam.test", [
    { address: "*@spam.test", is_catchall: true, forwarding_to: "dest@else.test", forwarding_verified_at: new Date() },
  ]);
  putRaw("spam1");
  const before = forwards().length;
  await receive("spam1", "anything@spam.test", { spamVerdict: { status: "FAIL" } });
  assert.equal(forwards().length, before);
  assert.equal((await list(user.token)).json.emails.length, 0);

  const spam = (await list(user.token, "?folder=spam")).json.emails;
  assert.equal(spam.length, 1);
  assert.equal(spam[0].deliveredTo, "anything@spam.test");
  assert.equal(spam[0].forwardStatus, "skipped");

  const rescued = await h.request("PUT", "/api/emails", { token: user.token, body: { ids: [spam[0].id], isSpam: false } });
  assert.equal(rescued.json.updated, 1);
  assert.equal((await list(user.token)).json.emails.length, 1);
});

test("an already forwarded message is not forwarded again", { skip }, async () => {
  const user = await h.createUser("loop@users.test");
  await h.createActiveDomain(user.id, "loop.test", [
    { address: "me@loop.test", forwarding_to: "dest@else.test", forwarding_verified_at: new Date() },
  ]);
  putRaw("loop1", { extraHeaders: "X-Selfinbox-Forwarded: 1\r\n" });
  const before = forwards().length;
  await receive("loop1", "me@loop.test");
  assert.equal(forwards().length, before);
  assert.equal((await list(user.token)).json.emails[0].forwardStatus, "skipped");
});

test("a missing S3 object fails the notification so SNS retries", { skip }, async () => {
  const user = await h.createUser("retry@users.test");
  await h.createActiveDomain(user.id, "retry.test", [{ address: "me@retry.test" }]);
  await assert.rejects(receive("gone", "me@retry.test"), /NoSuchKey/);
  putRaw("gone", { subject: "NUL \0 byte" });
  await receive("gone", "me@retry.test");
  assert.equal((await list(user.token)).json.emails.length, 1);
});

test("sent mail moves through delivery states and the worst outcome wins", { skip }, async () => {
  const user = await h.createUser("send@users.test");
  await h.createActiveDomain(user.id, "send.test", [{ address: "me@send.test", display_name: "Me" }, { address: "off@send.test", is_active: false }]);
  const send = (body: object) =>
    h.request("POST", "/api/emails/send", { token: user.token, body: { from: "me@send.test", to: ["a@x.test"], subject: "S", bodyText: "B", ...body } });

  const ok = await send({ cc: ["c@x.test"] });
  assert.equal(ok.status, 201);
  assert.equal(ok.json.deliveryStatus, "sent");
  const { id: messageId, to } = lastFrom("me@send.test");
  assert.deepEqual(to, ["a@x.test", "c@x.test"]);

  const status = async () => (await h.request("GET", `/api/emails/${ok.json.id}`, { token: user.token })).json.deliveryStatus;
  await handleDelivery({ notificationType: "Delivery", mail: { messageId }, delivery: { recipients: ["c@x.test"] } });
  assert.equal(await status(), "delivered");
  await handleDelivery({ notificationType: "Bounce", mail: { messageId }, bounce: { bounceType: "Permanent", feedbackId: "fb1", bouncedRecipients: [{ emailAddress: "a@x.test" }] } });
  assert.equal(await status(), "bounced");
  await handleDelivery({ notificationType: "Delivery", mail: { messageId }, delivery: { recipients: ["c@x.test"] } });
  assert.equal(await status(), "bounced");
  assert.equal((await list(user.token, "?status=failed")).json.emails.length, 1);

  assert.equal((await send({ from: "off@send.test" })).status, 403);
  assert.equal((await send({ from: "other@send.test" })).status, 403);
  assert.equal((await send({ from: "me@forward.test" })).status, 403);
  assert.equal((await send({ from: "a@evil.test@send.test" })).status, 400);

  h.failures.send = Object.assign(new Error("Email address is not verified."), { name: "MessageRejected", $metadata: { httpStatusCode: 400 } });
  const rejected = await send({});
  h.failures.send = null;
  assert.equal(rejected.status, 422);
  assert.equal((await list(user.token, "?folder=outbound")).json.emails.length, 1);
});

test("a send SES never answered stays in Sent as unconfirmed", { skip }, async () => {
  const user = await h.createUser("lost@users.test");
  await h.createActiveDomain(user.id, "lost.test", [{ address: "me@lost.test" }]);
  const outcome = async (failure: object) => {
    h.failures.send = Object.assign(new Error("failed"), failure);
    const res = await h.request("POST", "/api/emails/send", { token: user.token, body: { from: "me@lost.test", to: "a@x.test", subject: "S", bodyText: "B" } });
    h.failures.send = null;
    const { json } = await list(user.token, "?folder=outbound");
    await h.sql`DELETE FROM emails WHERE user_id = ${user.id}`;
    return { status: res.status, error: res.json.error, kept: json.emails.map((e: any) => e.deliveryStatus) };
  };

  for (const failure of [{ code: "ECONNRESET" }, { name: "TimeoutError" }, { $metadata: { httpStatusCode: 503 } }]) {
    const { status, error, kept } = await outcome(failure);
    assert.equal(status, 502);
    assert.match(error, /may have been sent/);
    assert.deepEqual(kept, ["sending"]);
  }
  for (const failure of [{ code: "ENOTFOUND" }, { name: "CredentialsProviderError" }, { $metadata: { httpStatusCode: 400 } }]) {
    const { error, kept } = await outcome(failure);
    assert.doesNotMatch(error, /may have been sent/);
    assert.deepEqual(kept, []);
  }
});

test("a report that beats the stored message id is retried, an old one is dropped", { skip }, async () => {
  const report = (timestamp: Date) =>
    handleDelivery({ notificationType: "Delivery", mail: { messageId: "unknown", timestamp: timestamp.toISOString() }, delivery: { recipients: ["a@x.test"] } });
  await assert.rejects(report(new Date()), /yet/);
  await report(new Date(Date.now() - 60_000));
});

test("a malformed attachment type doesn't cost the email", { skip }, async () => {
  const user = await h.createUser("type@users.test");
  await h.createActiveDomain(user.id, "type.test", [{ address: "me@type.test" }]);
  putRaw("type1", { attachment: "text", attachmentType: "application/p\u0131\x01df" });
  await receive("type1", "me@type.test");
  const { json } = await list(user.token);
  const { attachments } = (await h.request("GET", `/api/emails/${json.emails[0].id}`, { token: user.token })).json;
  assert.equal(attachments[0].contentType, "application/octet-stream");
  assert.equal((await h.request("GET", `/api/emails/${json.emails[0].id}/attachments/0`, { token: user.token })).status, 200);
});

test("repeated complaints suspend the sender, a redelivered one doesn't count twice", { skip }, async () => {
  const user = await h.createUser("complaint@users.test");
  await h.createActiveDomain(user.id, "complaint.test", [{ address: "me@complaint.test" }]);
  const send = () =>
    h.request("POST", "/api/emails/send", { token: user.token, body: { from: "me@complaint.test", to: "a@x.test", subject: "S", bodyText: "B" } });
  const complain = (messageId: string, feedbackId: string) =>
    handleDelivery({ notificationType: "Complaint", mail: { messageId }, complaint: { feedbackId, complainedRecipients: [{ emailAddress: "a@x.test" }] } });

  await send();
  const { id } = lastFrom("me@complaint.test");
  for (let i = 0; i < 4; i++) await complain(id, "c1");
  assert.equal((await send()).status, 201);
  await complain(id, "c2");
  await complain(id, "c3");
  assert.equal((await send()).status, 403);
});

test("replying threads the message and forwarding includes the original attachment", { skip }, async () => {
  const user = await h.createUser("reply@users.test");
  await h.createActiveDomain(user.id, "reply.test", [{ address: "me@reply.test" }]);
  putRaw("orig", { attachment: "original bytes" });
  await receive("orig", "me@reply.test");
  const [original] = (await list(user.token)).json.emails;
  const base = { from: "me@reply.test", to: "a@x.test", subject: "S", bodyText: "B" };

  await h.request("POST", "/api/emails/send", { token: user.token, body: { ...base, inReplyTo: original.id } });
  assert.match(lastFrom("me@reply.test").raw, /^In-Reply-To: <orig@sender\.test>/m);
  await h.request("POST", "/api/emails/send", { token: user.token, body: { ...base, forwardOf: original.id } });
  assert.match(lastFrom("me@reply.test").raw, /note\.txt/);

  const stranger = await h.createUser("stranger@users.test");
  await h.createActiveDomain(stranger.id, "stranger.test", [{ address: "me@stranger.test" }]);
  const stolen = await h.request("POST", "/api/emails/send", { token: stranger.token, body: { ...base, from: "me@stranger.test", forwardOf: original.id } });
  assert.equal(stolen.status, 404);
  for (const path of ["", "/attachments/0"]) {
    assert.equal((await h.request("GET", `/api/emails/${original.id}${path}`, { token: stranger.token })).status, 404);
  }
  const ids = [original.id];
  assert.equal((await h.request("PUT", "/api/emails", { token: stranger.token, body: { ids, isRead: true } })).json.updated, 0);
  assert.equal((await h.request("POST", "/api/emails/delete", { token: stranger.token, body: { ids } })).json.deleted, 0);

  const file = await h.request("GET", `/api/emails/${original.id}/attachments/0`, { token: user.token });
  assert.match(file.text, /original bytes/);
  assert.match(file.headers.get("content-disposition")!, /^attachment/);

  assert.equal((await h.request("POST", "/api/emails/delete", { token: user.token, body: { ids } })).json.deleted, 1);
  assert.equal([...h.objects.keys()].some((key) => key === "incoming/orig" || key.includes(original.id)), false);
});

test("bulk changes touch only the chosen emails and never file sent mail as spam", { skip }, async () => {
  const user = await h.createUser("bulk@users.test");
  const domainId = await h.createActiveDomain(user.id, "bulk.test", [{ address: "me@bulk.test" }]);
  await h.sql`
    INSERT INTO emails (id, user_id, domain_id, address, direction, from_addr, to_addrs, subject)
    SELECT 'bulk' || n, ${user.id}, ${domainId}, 'me@bulk.test', CASE n WHEN 3 THEN 'outbound' ELSE 'inbound' END, 'a@x.test', '[]', 'S'
    FROM generate_series(1, 4) n
  `;
  const update = (body: unknown) => h.request("PUT", "/api/emails", { token: user.token, body });
  const find = async (id: string) => (await h.request("GET", `/api/emails/${id}`, { token: user.token })).json;

  assert.equal((await update({ ids: ["bulk1", "bulk2", "bulk3"], isRead: true, isSpam: true })).json.updated, 3);
  assert.deepEqual([(await find("bulk1")).isRead, (await find("bulk1")).isSpam], [true, true]);
  assert.equal((await find("bulk3")).isSpam, false);
  assert.deepEqual([(await find("bulk4")).isRead, (await find("bulk4")).isSpam], [false, false]);

  await update({ ids: ["bulk1"], isRead: false });
  assert.equal((await find("bulk1")).isSpam, true); // an omitted field stays as it was

  for (const body of [{ isRead: true }, { ids: [], isRead: true }, { ids: "bulk1", isRead: true }, { ids: [1], isRead: true }, { ids: ["bulk1"] }]) {
    assert.equal((await update(body)).status, 400);
  }
});

test("the list pages through equal timestamps without gaps and escapes LIKE", { skip }, async () => {
  const user = await h.createUser("page@users.test");
  const domainId = await h.createActiveDomain(user.id, "page.test", [{ address: "me@page.test" }]);
  await h.sql`
    INSERT INTO emails (id, user_id, domain_id, address, direction, from_addr, to_addrs, subject)
    SELECT 'p' || n, ${user.id}, ${domainId}, 'me@page.test', 'inbound', 'a@x.test', '[]', CASE n WHEN 1 THEN '100% off' ELSE 'mail ' || n END
    FROM generate_series(1, 120) n
  `;
  const seen = new Set<string>();
  let cursor: string | null = null;
  do {
    const { json } = await list(user.token, cursor ? `?cursor=${encodeURIComponent(cursor)}` : "");
    for (const email of json.emails) seen.add(email.id);
    cursor = json.nextCursor;
  } while (cursor);
  assert.equal(seen.size, 120);
  assert.equal((await list(user.token, `?search=${encodeURIComponent("0%")}`)).json.emails.length, 1);
  assert.equal((await list(user.token, "?cursor=junk")).status, 400);

  const usage = (await h.request("GET", "/api/usage", { token: user.token })).json;
  assert.equal(usage.emailsReceived, 120);
  assert.equal(usage.unread, 120);
  assert.equal(usage.receivedByDay.length, 30);
});
