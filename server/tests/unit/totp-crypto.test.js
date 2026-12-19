import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  decryptTotpSecret,
  encryptTotpSecret,
  rotateTotpSecret,
  TOTP_SECRET_VERSION,
} from "../../src/security/totp-crypto.js";

const key = Buffer.alloc(32, 3);
const nextKey = Buffer.alloc(32, 4);
const secret = Buffer.from("JBSWY3DPEHPK3PXP", "ascii");

describe("TOTP secret encryption", () => {
  it("encrypts and decrypts a versioned blob", () => {
    const blob = encryptTotpSecret(secret, key);

    assert.equal(Buffer.isBuffer(blob), true);
    assert.equal(blob[0], TOTP_SECRET_VERSION);
    assert.equal(blob.length <= 255, true);
    assert.deepEqual(decryptTotpSecret(blob, key), secret);
    assert.equal(blob.includes(secret), false);
  });

  it("rejects null keys, malformed blobs and unsupported versions", () => {
    assert.throws(() => encryptTotpSecret(secret, null), {
      message: "TOTP encryption key must be 32 bytes.",
    });
    assert.throws(() => decryptTotpSecret(Buffer.alloc(4), key), {
      message: "TOTP secret blob is invalid.",
    });

    const blob = encryptTotpSecret(secret, key);
    blob[0] = 9;
    assert.throws(() => decryptTotpSecret(blob, key), {
      message: "TOTP secret version is unsupported.",
    });
  });

  it("detects tampering and wrong keys", () => {
    const blob = encryptTotpSecret(secret, key);
    const tampered = Buffer.from(blob);
    tampered[tampered.length - 1] ^= 1;

    assert.throws(() => decryptTotpSecret(tampered, key), {
      message: "TOTP secret verification failed.",
    });
    assert.throws(() => decryptTotpSecret(blob, nextKey), {
      message: "TOTP secret verification failed.",
    });
  });

  it("supports controlled re-encryption rotation", () => {
    const original = encryptTotpSecret(secret, key);
    const rotated = rotateTotpSecret(original, key, nextKey);

    assert.deepEqual(decryptTotpSecret(rotated, nextKey), secret);
    assert.throws(() => decryptTotpSecret(rotated, key), {
      message: "TOTP secret verification failed.",
    });
  });

  it("never exposes secret values in errors", () => {
    const blob = encryptTotpSecret(secret, key);

    assert.throws(
      () => decryptTotpSecret(blob, nextKey),
      (error) => !error.message.includes(secret.toString("utf8")),
    );
  });
});
