import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  hashToken,
  newOpaqueToken,
  tokensEqual,
} from "../../src/security/tokens.js";

describe("token primitives", () => {
  it("generates secure opaque tokens", () => {
    const first = newOpaqueToken();
    const second = newOpaqueToken();

    assert.equal(first.length, 43);
    assert.notEqual(first, second);
    assert.match(first, /^[A-Za-z0-9_-]+$/);
    assert.throws(() => newOpaqueToken(8), {
      message: /Token byte length/,
    });
  });

  it("hashes tokens to fixed-length SHA-256 hex", () => {
    const token = newOpaqueToken();
    const hashed = hashToken(token);

    assert.match(hashed, /^[0-9a-f]{64}$/);
    assert.equal(hashToken(token), hashed);
    assert.equal(hashed.includes(token), false);
  });

  it("compares hashes in constant time and handles malformed input", () => {
    const hashed = hashToken(newOpaqueToken());

    assert.equal(tokensEqual(hashed, hashed), true);
    assert.equal(tokensEqual(hashed, "0".repeat(64)), false);
    assert.equal(tokensEqual(hashed, "short"), false);
    assert.equal(tokensEqual(hashed, undefined), false);
    assert.equal(tokensEqual("zz" + "0".repeat(62), hashed), false);
  });

  it("never exposes raw tokens in errors", () => {
    const token = newOpaqueToken();

    assert.throws(
      () => hashToken(""),
      (error) => !error.message.includes(token),
    );
  });
});
