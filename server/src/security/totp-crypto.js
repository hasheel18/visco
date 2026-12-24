import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

export const TOTP_SECRET_VERSION = 1;

const IV_BYTES = 12;
const TAG_BYTES = 16;
const HEADER_BYTES = 1 + IV_BYTES + TAG_BYTES;

function requireKey(keyBuffer) {
  if (!Buffer.isBuffer(keyBuffer) || keyBuffer.length !== 32) {
    throw new Error("TOTP encryption key must be 32 bytes.");
  }
}

function aad() {
  return Buffer.from([TOTP_SECRET_VERSION]);
}

export function encryptTotpSecret(secret, keyBuffer) {
  requireKey(keyBuffer);
  if (!Buffer.isBuffer(secret) || secret.length === 0) {
    throw new Error("TOTP secret must be a non-empty Buffer.");
  }

  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv("aes-256-gcm", keyBuffer, iv);
  cipher.setAAD(aad());
  const ciphertext = Buffer.concat([cipher.update(secret), cipher.final()]);

  return Buffer.concat([
    Buffer.from([TOTP_SECRET_VERSION]),
    iv,
    cipher.getAuthTag(),
    ciphertext,
  ]);
}

export function decryptTotpSecret(blob, keyBuffer) {
  requireKey(keyBuffer);
  if (!Buffer.isBuffer(blob) || blob.length < HEADER_BYTES) {
    throw new Error("TOTP secret blob is invalid.");
  }
  if (blob[0] !== TOTP_SECRET_VERSION) {
    throw new Error("TOTP secret version is unsupported.");
  }

  const iv = blob.subarray(1, 1 + IV_BYTES);
  const tag = blob.subarray(1 + IV_BYTES, HEADER_BYTES);
  const ciphertext = blob.subarray(HEADER_BYTES);

  try {
    const decipher = createDecipheriv("aes-256-gcm", keyBuffer, iv);
    decipher.setAAD(aad());
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  } catch {
    throw new Error("TOTP secret verification failed.");
  }
}

export function rotateTotpSecret(blob, currentKey, nextKey) {
  const plaintext = decryptTotpSecret(blob, currentKey);
  return encryptTotpSecret(plaintext, nextKey);
}
