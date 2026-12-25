import { test } from "node:test";
import assert from "node:assert/strict";
import { parseRawEmail } from "../src/lib/email-parser.js";
import { buildMime } from "../src/lib/mime.js";

const base = { from: { name: "Özer Ş", address: "me@example.com" }, to: ["you@example.org"], subject: "Merhaba dünya", text: "Selam" };

test("non-ASCII names and subjects survive a round trip as encoded headers", async () => {
  const raw = await buildMime(base);
  const headers = raw.toString("latin1").split("\r\n\r\n")[0]!;
  assert.match(headers, /^[\x00-\x7f]*$/);
  const parsed = await parseRawEmail(raw);
  assert.equal(parsed.fromName, "Özer Ş");
  assert.equal(parsed.subject, "Merhaba dünya");
});

test("replies carry threading headers and attachments keep their name and bytes", async () => {
  const raw = await buildMime({
    ...base,
    inReplyTo: "<orig@example.org>",
    attachments: [{ filename: "a.txt", contentType: "text/plain", content: Buffer.from("hi") }],
  });
  assert.match(raw.toString(), /^In-Reply-To: <orig@example\.org>/m);
  assert.match(raw.toString(), /^References: <orig@example\.org>/m);
  const [att] = (await parseRawEmail(raw)).attachments;
  assert.equal(att!.filename, "a.txt");
  assert.equal(att!.content.toString(), "hi");
});

test("a line break in a subject cannot add a header", async () => {
  const raw = await buildMime({ ...base, subject: "x\r\nBcc: evil@example.net" });
  assert.doesNotMatch(raw.toString(), /^Bcc:/m);
});
