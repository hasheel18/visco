import assert from "node:assert/strict";
import { generate as generateAt } from "otplib";
import { describe, it } from "node:test";

import {
  buildOtpauthUri,
  canChangeFactor,
  canEnroll,
  generateTotpCode,
  generateTotpSecret,
  requiresTotp,
  verifyTotpCode,
} from "../../src/security/totp.js";

describe("TOTP primitives", () => {
  it("generates secrets and six-digit codes", async () => {
    const secret = generateTotpSecret();
    const code = await generateTotpCode(secret);

    assert.match(secret, /^[A-Z2-7]+$/);
    assert.match(code, /^\d{6}$/);
  });

  it("verifies within the approved two-step window", async () => {
    const secret = generateTotpSecret();
    const now = Math.floor(Date.now() / 1000);
    const previous = await generateAt({
      secret,
      period: 30,
      epoch: now - 30,
    });
    const current = await generateAt({ secret, period: 30, epoch: now });
    const outside = await generateAt({
      secret,
      period: 30,
      epoch: now + 90,
    });

    assert.equal(await verifyTotpCode({ secret, code: previous }), true);
    assert.equal(await verifyTotpCode({ secret, code: current }), true);
    assert.equal(await verifyTotpCode({ secret, code: outside }), false);
    assert.equal(await verifyTotpCode({ secret, code: "12345" }), false);
  });

  it("rejects a non-approved window", async () => {
    const secret = generateTotpSecret();

    await assert.rejects(
      () => verifyTotpCode({ secret, code: "000000", window: 2 }),
      {
        message: "TOTP window must be one time step.",
      },
    );
  });

  it("builds enrollment URIs without echoing secrets in errors", () => {
    const secret = generateTotpSecret();
    const uri = buildOtpauthUri({ accountName: "user@example.com", secret });

    assert.equal(uri.startsWith("otpauth://totp/Visco:"), true);
    assert.equal(uri.includes(secret), true);
    assert.throws(
      () => buildOtpauthUri({ accountName: "", secret }),
      (error) => !error.message.includes(secret),
    );
  });

  it("exposes pure enrollment and factor-change policy helpers", () => {
    assert.equal(canEnroll({ totp_enrolled_at: null }), true);
    assert.equal(canEnroll({ totp_enrolled_at: "2026-01-01" }), false);
    assert.equal(requiresTotp({ totp_enrolled_at: null }), false);
    assert.equal(requiresTotp({ totp_enrolled_at: "2026-01-01" }), true);
    assert.equal(
      canChangeFactor({ totpVerifiedAt: "2026-01-01", currentCodeValid: true }),
      true,
    );
    assert.equal(
      canChangeFactor({ totpVerifiedAt: null, currentCodeValid: true }),
      false,
    );
    assert.equal(
      canChangeFactor({
        totpVerifiedAt: "2026-01-01",
        currentCodeValid: false,
      }),
      false,
    );
  });
});
