import { SESSION_COOKIE_MAX_LENGTH } from "../config/session.js";

const namePattern = /^[A-Za-z0-9_-]{1,64}$/;
const valuePattern = /^[A-Za-z0-9._~-]{16,512}$/;
const headerLimit = 4096;

function safeDecode(value) {
  try {
    return decodeURIComponent(value);
  } catch {
    return null;
  }
}

/**
 * Strictly parse a single named cookie. A duplicate, malformed or oversized
 * header is treated as an absent cookie so authentication fails closed.
 */
export function parseSessionCookie(header, name) {
  if (typeof header !== "string" || header.length > headerLimit) {
    return null;
  }
  if (!namePattern.test(name)) {
    return null;
  }

  let found = null;
  for (const part of header.split(";")) {
    const separator = part.indexOf("=");
    if (separator < 0) {
      continue;
    }
    const rawName = part.slice(0, separator).trim();
    if (safeDecode(rawName) !== name) {
      continue;
    }
    const value = safeDecode(part.slice(separator + 1).trim());
    if (value === null || found !== null) {
      return null;
    }
    found = value;
  }

  if (found === null || !valuePattern.test(found)) {
    return null;
  }
  if (found.length > SESSION_COOKIE_MAX_LENGTH) {
    return null;
  }
  return found;
}

function attributeString(name, value, options) {
  if (!namePattern.test(name)) {
    throw new Error("Session cookie name is invalid.");
  }
  const attributes = [`${name}=${value}`, "Path=/", "HttpOnly", "SameSite=Lax"];
  if (options?.secure === true) {
    attributes.push("Secure");
  }
  return attributes.join("; ");
}

export function serializeSessionCookie(name, token, options = {}) {
  if (typeof token !== "string" || !valuePattern.test(token)) {
    throw new Error("Session token is invalid.");
  }
  return attributeString(name, token, options);
}

export function serializeClearCookie(name, options = {}) {
  return `${attributeString(name, "", options)}; Max-Age=0`;
}
