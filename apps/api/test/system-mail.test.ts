import { test } from "node:test";
import assert from "node:assert/strict";
import { sendVerificationMail } from "../src/services/system-mail.js";

test("system mail rejects when FROM_EMAIL is missing so callers can report it", async () => {
  process.env.AWS_ACCESS_KEY_ID = "test";
  delete process.env.FROM_EMAIL;
  await assert.rejects(sendVerificationMail("a@example.test", "t"), /FROM_EMAIL/);
});

test("production without AWS credentials is an error, not a silent success", async () => {
  delete process.env.AWS_ACCESS_KEY_ID;
  process.env.NODE_ENV = "production";
  await assert.rejects(sendVerificationMail("a@example.test", "t"), /FROM_EMAIL/);
});
