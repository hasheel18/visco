import { createHmac } from "node:crypto";
import { isIP } from "node:net";

function requireKey(keyBuffer) {
  if (!Buffer.isBuffer(keyBuffer) || keyBuffer.length !== 32) {
    throw new Error("Throttle key must be 32 bytes.");
  }
}

export function normalizeEmail(email) {
  if (typeof email !== "string" || email.trim() === "") {
    throw new Error("Email must be a non-empty string.");
  }
  return email.trim().toLowerCase();
}

export function canonicalIp(ip) {
  if (typeof ip !== "string") {
    throw new Error("IP address must be a string.");
  }
  const version = isIP(ip);
  if (version === 4) {
    return ip.split(".").map(Number).join(".");
  }
  if (version === 6) {
    return new URL(`http://[${ip}]/`).hostname.replace(/^\[|\]$/g, "");
  }
  throw new Error("IP address is invalid.");
}

function hmacIdentifier(value, keyBuffer) {
  return createHmac("sha256", keyBuffer).update(value).digest("hex");
}

export function accountIdentifier(email, keyBuffer) {
  requireKey(keyBuffer);
  return hmacIdentifier(`account:${normalizeEmail(email)}`, keyBuffer);
}

export function ipIdentifier(ip, keyBuffer) {
  requireKey(keyBuffer);
  return hmacIdentifier(`ip:${canonicalIp(ip)}`, keyBuffer);
}
