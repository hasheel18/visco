import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

const hexHashPattern = /^[0-9a-f]{64}$/i;

export function newOpaqueToken(bytes = 32) {
  if (!Number.isInteger(bytes) || bytes < 16) {
    throw new Error("Token byte length must be an integer of at least 16.");
  }
  return randomBytes(bytes).toString("base64url");
}

export function hashToken(token) {
  if (typeof token !== "string" || token.length === 0) {
    throw new Error("Token must be a non-empty string.");
  }
  return createHash("sha256").update(token).digest("hex");
}

export function tokensEqual(leftHash, rightHash) {
  if (typeof leftHash !== "string" || typeof rightHash !== "string") {
    return false;
  }
  if (!hexHashPattern.test(leftHash) || !hexHashPattern.test(rightHash)) {
    return false;
  }
  return timingSafeEqual(
    Buffer.from(leftHash, "hex"),
    Buffer.from(rightHash, "hex"),
  );
}
