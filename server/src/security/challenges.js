import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

export const CHALLENGE_PURPOSES = Object.freeze([
  "login_verify",
  "initial_enrollment",
  "factor_change",
  "recovery_reenrollment",
]);

const CHALLENGE_VERSION = 1;
const MAX_LIFETIME_SECONDS = 300;
const jtiPattern = /^[A-Za-z0-9_-]{16,}$/;

function requireKey(keyBuffer) {
  if (!Buffer.isBuffer(keyBuffer) || keyBuffer.length !== 32) {
    throw new Error("Challenge key must be 32 bytes.");
  }
}

function nowSeconds() {
  return Math.floor(Date.now() / 1000);
}

export function newChallengeId() {
  return randomBytes(16).toString("base64url");
}

function validatePayload(payload, allowedPurposes) {
  if (!payload || typeof payload !== "object") {
    throw new Error("Challenge payload is invalid.");
  }
  if (payload.v !== CHALLENGE_VERSION) {
    throw new Error("Challenge version is unsupported.");
  }
  if (!allowedPurposes.includes(payload.p)) {
    throw new Error("Challenge purpose is not allowed.");
  }
  if (!Number.isSafeInteger(payload.a) || payload.a < 1) {
    throw new Error("Challenge admin identifier is invalid.");
  }
  if (typeof payload.j !== "string" || !jtiPattern.test(payload.j)) {
    throw new Error("Challenge identifier is invalid.");
  }
  if (
    !Number.isSafeInteger(payload.iat) ||
    !Number.isSafeInteger(payload.exp)
  ) {
    throw new Error("Challenge timestamps are invalid.");
  }
  if (payload.exp <= payload.iat) {
    throw new Error("Challenge lifetime is invalid.");
  }
  if (payload.exp - payload.iat > MAX_LIFETIME_SECONDS) {
    throw new Error("Challenge lifetime exceeds five minutes.");
  }

  const now = nowSeconds();
  if (payload.iat > now) {
    throw new Error("Challenge is issued in the future.");
  }
  if (payload.exp <= now) {
    throw new Error("Challenge has expired.");
  }
}

export function signChallenge(payload, keyBuffer) {
  requireKey(keyBuffer);
  const allowedPurposes = CHALLENGE_PURPOSES;
  const prepared = {
    v: CHALLENGE_VERSION,
    p: payload?.p,
    a: payload?.a,
    j: payload?.j ?? newChallengeId(),
    iat: payload?.iat ?? nowSeconds(),
    exp: payload?.exp,
  };
  validatePayload(prepared, allowedPurposes);

  const encoded = Buffer.from(JSON.stringify(prepared)).toString("base64url");
  const signature = createHmac("sha256", keyBuffer)
    .update(encoded)
    .digest("base64url");
  return `${encoded}.${signature}`;
}

export function verifyChallenge(
  token,
  keyBuffer,
  allowedPurposes = CHALLENGE_PURPOSES,
) {
  requireKey(keyBuffer);
  if (typeof token !== "string") {
    throw new Error("Challenge token is invalid.");
  }
  const parts = token.split(".");
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    throw new Error("Challenge token is malformed.");
  }

  let suppliedSignature;
  let expectedSignature;
  try {
    suppliedSignature = Buffer.from(parts[1], "base64url");
    expectedSignature = createHmac("sha256", keyBuffer)
      .update(parts[0])
      .digest();
  } catch {
    throw new Error("Challenge signature is invalid.");
  }
  if (
    suppliedSignature.length !== expectedSignature.length ||
    !timingSafeEqual(suppliedSignature, expectedSignature)
  ) {
    throw new Error("Challenge signature is invalid.");
  }

  let payload;
  try {
    payload = JSON.parse(Buffer.from(parts[0], "base64url").toString("utf8"));
  } catch {
    throw new Error("Challenge payload is invalid.");
  }
  validatePayload(payload, allowedPurposes);
  return Object.freeze(payload);
}
