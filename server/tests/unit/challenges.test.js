import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { describe, it } from "node:test";

import {
  CHALLENGE_PURPOSES,
  newChallengeId,
  signChallenge,
  verifyChallenge,
} from "../../src/security/challenges.js";

const key = Buffer.alloc(32, 5);

function signRaw(payload) {
  const encoded = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const signature = createHmac("sha256", key)
    .update(encoded)
    .digest("base64url");
  return `${encoded}.${signature}`;
}

describe("challenge primitives", () => {
  it("signs and verifies a purpose-bound challenge", () => {
    const now = Math.floor(Date.now() / 1000);
    const token = signChallenge(
      { p: "login_verify", a: 1, exp: now + 300 },
      key,
    );
    const payload = verifyChallenge(token, key);

    assert.equal(payload.p, "login_verify");
    assert.equal(payload.a, 1);
    assert.equal(payload.j.length >= 16, true);
    assert.equal(payload.exp - payload.iat <= 300, true);
    assert.equal(Object.isFrozen(payload), true);
    assert.equal(CHALLENGE_PURPOSES.includes("factor_change"), true);
  });

  it("generates cryptographically secure identifiers", () => {
    const first = newChallengeId();
    const second = newChallengeId();

    assert.notEqual(first, second);
    assert.match(first, /^[A-Za-z0-9_-]{16,}$/);
  });

  it("rejects tampering before trusting payload data", () => {
    const now = Math.floor(Date.now() / 1000);
    const token = signChallenge(
      { p: "login_verify", a: 1, exp: now + 300 },
      key,
    );
    const parts = token.split(".");
    parts[0] = (parts[0][0] === "A" ? "B" : "A") + parts[0].slice(1);
    const tampered = parts.join(".");

    assert.throws(
      () => verifyChallenge(tampered, key),
      (error) =>
        error.message === "Challenge signature is invalid." &&
        !error.message.includes(tampered),
    );
  });

  it("rejects expired and future-issued challenges", () => {
    const now = Math.floor(Date.now() / 1000);
    const expired = signRaw({
      v: 1,
      p: "login_verify",
      a: 1,
      j: newChallengeId(),
      iat: now - 600,
      exp: now - 300,
    });
    const future = signRaw({
      v: 1,
      p: "login_verify",
      a: 1,
      j: newChallengeId(),
      iat: now + 60,
      exp: now + 120,
    });

    assert.throws(() => verifyChallenge(expired, key), {
      message: "Challenge has expired.",
    });
    assert.throws(() => verifyChallenge(future, key), {
      message: "Challenge is issued in the future.",
    });
  });

  it("validates purpose, lifetime and malformed payloads", () => {
    const now = Math.floor(Date.now() / 1000);

    assert.throws(
      () => signChallenge({ p: "login_verify", a: 1, exp: now + 600 }, key),
      { message: "Challenge lifetime exceeds five minutes." },
    );

    const token = signChallenge(
      { p: "factor_change", a: 1, exp: now + 300 },
      key,
    );
    assert.throws(() => verifyChallenge(token, key, ["login_verify"]), {
      message: "Challenge purpose is not allowed.",
    });

    const encoded = Buffer.from("not-json").toString("base64url");
    const malformed = `${encoded}.${createHmac("sha256", key)
      .update(encoded)
      .digest("base64url")}`;
    assert.throws(
      () => verifyChallenge(malformed, key),
      (error) =>
        error.message === "Challenge payload is invalid." &&
        !error.message.includes(malformed),
    );
  });
});
