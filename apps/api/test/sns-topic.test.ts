import { test } from "node:test";
import assert from "node:assert/strict";
import { isTrustedTopic } from "../src/lib/sns-topic.js";

const OWN = "arn:aws:sns:eu-west-1:111111111111:selfinbox-ses-inbound";
const OTHER = "arn:aws:sns:eu-west-1:222222222222:selfinbox-ses-inbound";
const account = async () => "111111111111";

test("with an allowlist only the listed topics are trusted", async () => {
  assert.equal(await isTrustedTopic(OWN, `${OWN}, arn:other`, account), true);
  assert.equal(await isTrustedTopic(`${OWN}-2`, OWN, account), false);
});

test("without an allowlist only topics in our own AWS account are trusted", async () => {
  assert.equal(await isTrustedTopic(OWN, "", account), true);
  assert.equal(await isTrustedTopic(OTHER, "", account), false);
  assert.equal(await isTrustedTopic("arn:aws:sqs:eu-west-1:111111111111:x", "", account), false);
  assert.equal(await isTrustedTopic(undefined, "", account), false);
});

test("an unreachable STS fails the check instead of trusting the topic", async () => {
  await assert.rejects(isTrustedTopic(OWN, "", async () => { throw new Error("sts down"); }), /sts down/);
});
