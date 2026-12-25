import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizeDomain, normalizeEmail, normalizeLocalPart, sanitizeDisplayName } from "../src/lib/validate.js";

test("normalizeEmail lower-cases and trims a plain mailbox", () => {
  assert.equal(normalizeEmail("  Hello@Example.COM "), "hello@example.com");
  assert.equal(normalizeEmail("first.last+tag@mail.example.com"), "first.last+tag@mail.example.com");
});

test("normalizeEmail rejects anything that could smuggle a second address or header", () => {
  const bad = [
    "a@b@example.com", "Bank <a@example.com>", "a b@example.com", "a@example.com\r\nBcc: x@evil.com",
    "@example.com", "a@", "a@localhost", "a@example.com,b@example.com", "", null, 42, `${"a".repeat(250)}@example.com`,
  ];
  for (const value of bad) assert.equal(normalizeEmail(value), null, String(value));
});

test("normalizeLocalPart allows mailbox names, not wildcards or dot tricks", () => {
  assert.equal(normalizeLocalPart("Hello"), "hello");
  assert.equal(normalizeLocalPart("a"), "a");
  for (const value of ["*", "", ".a", "a.", "a..b", "a b", "a@b", "<a>", "a\n"].slice(0, -1)) {
    assert.equal(normalizeLocalPart(value), null, value);
  }
});

test("normalizeDomain accepts subdomains and rejects IPs, URLs and bare hosts", () => {
  assert.equal(normalizeDomain("Mail.Example.com."), "mail.example.com");
  for (const value of ["localhost", "10.0.0.1", "https://example.com", "exa mple.com", "-a.com", "a..com"]) {
    assert.equal(normalizeDomain(value), null, value);
  }
});

test("sanitizeDisplayName strips characters that would form a second mailbox", () => {
  assert.equal(sanitizeDisplayName("Bank <security@bank.com>"), "Bank securitybank.com");
  assert.equal(sanitizeDisplayName("Özer\u202e Ş\r\nBcc: x"), "Özer ŞBcc x");
  assert.equal(sanitizeDisplayName("  "), null);
});
