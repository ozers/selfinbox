import { test } from "node:test";
import assert from "node:assert/strict";
import { evaluateReceipt } from "../src/lib/verdict.js";

const PASS = { status: "PASS" };
const FAIL = { status: "FAIL" };
const clean = { spamVerdict: PASS, virusVerdict: PASS, spfVerdict: PASS, dkimVerdict: PASS, dmarcVerdict: PASS };

test("clean mail is not spam", () => {
  const verdict = evaluateReceipt(clean);
  assert.equal(verdict.isSpam, false);
  assert.equal(verdict.results.spf, "PASS");
});

test("a spam or virus FAIL files the mail as spam", () => {
  assert.equal(evaluateReceipt({ ...clean, spamVerdict: FAIL }).isSpam, true);
  const infected = evaluateReceipt({ ...clean, virusVerdict: FAIL });
  assert.equal(infected.isSpam, true);
  assert.equal(infected.hasVirus, true);
});

test("inconclusive scans never hide mail", () => {
  for (const status of ["GRAY", "PROCESSING_FAILED", "DISABLED"]) {
    assert.equal(evaluateReceipt({ ...clean, spamVerdict: { status } }).isSpam, false, status);
  }
  assert.equal(evaluateReceipt({}).isSpam, false);
});

test("a DMARC failure counts only when the sender's policy asks for it", () => {
  const failed = { ...clean, dmarcVerdict: FAIL };
  assert.equal(evaluateReceipt({ ...failed, dmarcPolicy: "reject" }).isSpam, true);
  assert.equal(evaluateReceipt({ ...failed, dmarcPolicy: "QUARANTINE" }).isSpam, true);
  assert.equal(evaluateReceipt({ ...failed, dmarcPolicy: "none" }).isSpam, false);
});
