import { test } from "node:test";
import assert from "node:assert/strict";
import { forwardedIp, trustedHops } from "../src/middleware/rate-limit.js";

test("trustedHops reads TRUST_PROXY and defaults to trusting nothing", () => {
  assert.equal(trustedHops(""), 0);
  assert.equal(trustedHops("false"), 0);
  assert.equal(trustedHops("true"), 1);
  assert.equal(trustedHops("2"), 2);
});

test("forwardedIp ignores entries the client could have forged", () => {
  assert.equal(forwardedIp("6.6.6.6, 1.2.3.4", 1), "1.2.3.4");
  assert.equal(forwardedIp("6.6.6.6, 1.2.3.4, 10.0.0.1", 2), "1.2.3.4");
  assert.equal(forwardedIp("1.2.3.4", 2), "1.2.3.4");
  assert.equal(forwardedIp("1.2.3.4", 0), null);
  assert.equal(forwardedIp(undefined, 1), null);
});
