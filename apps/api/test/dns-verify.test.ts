import { test } from "node:test";
import assert from "node:assert/strict";
import { txtMatches } from "../src/lib/dns-verify.js";

const SPF = "v=spf1 include:amazonses.com ~all";

test("an SPF record merged with another provider still counts", () => {
  assert.equal(txtMatches(SPF, ["v=spf1 include:_spf.google.com include:amazonses.com -all"]), true);
  assert.equal(txtMatches(SPF, ["v=spf1 include:_spf.google.com ~all"]), false);
  assert.equal(txtMatches(SPF, ["v=spf1 include:amazonses.com.evil.net ~all"]), false);
});

test("any valid DMARC policy counts", () => {
  assert.equal(txtMatches("v=DMARC1; p=quarantine; rua=mailto:a@b.c", ["v=DMARC1; p=none"]), true);
  assert.equal(txtMatches("v=DMARC1; p=quarantine", ["google-site-verification=x"]), false);
});

test("ownership tokens must match exactly", () => {
  assert.equal(txtMatches("selfinbox-verify=abc", ["x", "selfinbox-verify=abc"]), true);
  assert.equal(txtMatches("selfinbox-verify=abc", ["selfinbox-verify=abcd"]), false);
});
