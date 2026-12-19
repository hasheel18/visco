import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  accountIdentifier,
  canonicalIp,
  ipIdentifier,
  normalizeEmail,
} from "../../src/security/identifiers.js";

const key = Buffer.alloc(32, 9);

describe("identifier primitives", () => {
  it("normalizes emails and canonicalizes IP addresses", () => {
    assert.equal(normalizeEmail(" User@Example.COM "), "user@example.com");
    assert.equal(
      canonicalIp("2001:0db8:0000:0000:0000:0000:0000:0001"),
      "2001:db8::1",
    );
    assert.equal(canonicalIp("192.0.2.1"), "192.0.2.1");
    assert.throws(() => canonicalIp("not-an-ip"), {
      message: "IP address is invalid.",
    });
  });

  it("derives deterministic domain-separated HMAC identifiers", () => {
    const account = accountIdentifier(" User@Example.COM ", key);
    const repeated = accountIdentifier("user@example.com", key);
    const ip = ipIdentifier("2001:0db8::1", key);
    const sameIp = ipIdentifier("2001:0db8:0000:0000:0000:0000:0000:0001", key);

    assert.match(account, /^[0-9a-f]{64}$/);
    assert.equal(account, repeated);
    assert.equal(ip, sameIp);
    assert.notEqual(account, ip);
    assert.equal(account.includes("user@example.com"), false);
    assert.equal(ip.includes("2001"), false);
  });

  it("rejects invalid inputs and missing keys without echoing values", () => {
    assert.throws(() => accountIdentifier("user@example.com", null), {
      message: "Throttle key must be 32 bytes.",
    });
    assert.throws(() => ipIdentifier("not-an-ip", key), {
      message: "IP address is invalid.",
    });
    assert.throws(() => accountIdentifier("", key), {
      message: "Email must be a non-empty string.",
    });
  });
});
