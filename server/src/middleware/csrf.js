import { createHmac, timingSafeEqual } from "node:crypto";

import { newOpaqueToken } from "../security/tokens.js";
import { hasVerifiedSession } from "./session.js";
import { parseSessionCookie } from "./cookie.js";

export const CSRF_COOKIE_NAME = "visco_csrf";
export const CSRF_HEADER_NAME = "x-csrf-token";

const cookieNamePattern = /^[A-Za-z0-9_-]{1,64}$/;
const tokenPattern = /^[A-Za-z0-9._~-]{16,512}$/;
const noncePattern = /^[A-Za-z0-9_-]{16,}$/;
const macPattern = /^[A-Za-z0-9_-]{43}$/;
const jsonContentTypePattern =
  /^application\/json(?:\s*;\s*charset=utf-8)?\s*$/i;
const csrfDomain = "visco-csrf:v1";

function sendCsrfError(response, code, message) {
  response.status(403).json({ error: { code, message } });
}

function equalStrings(left, right) {
  if (typeof left !== "string" || typeof right !== "string") {
    return false;
  }
  const leftBuffer = Buffer.from(left);
  const rightBuffer = Buffer.from(right);
  return (
    leftBuffer.length === rightBuffer.length &&
    timingSafeEqual(leftBuffer, rightBuffer)
  );
}

export function createCsrfProtection({
  security,
  cookieName = CSRF_COOKIE_NAME,
  headerName = CSRF_HEADER_NAME,
} = {}) {
  if (!cookieNamePattern.test(cookieName)) {
    throw new Error("CSRF cookie name is invalid.");
  }
  if (
    !Buffer.isBuffer(security?.challengeKey) ||
    security.challengeKey.length !== 32
  ) {
    throw new Error("A validated 32-byte CHALLENGE_KEY is required for CSRF.");
  }
  if (
    typeof security.publicOrigin !== "string" ||
    security.publicOrigin.length === 0
  ) {
    throw new Error("Validated PUBLIC_ORIGIN is required for CSRF.");
  }

  const key = Buffer.from(security.challengeKey);
  const secure = security.publicOrigin.startsWith("https:");
  const attributes = `Path=/; SameSite=Lax${secure ? "; Secure" : ""}`;

  function hmac(binding, nonce) {
    return createHmac("sha256", key)
      .update(`${csrfDomain}\n${binding}\n${nonce}`)
      .digest();
  }

  function bindingFor(session) {
    if (
      hasVerifiedSession(session) &&
      Number.isSafeInteger(session.id) &&
      session.id > 0
    ) {
      return `session:${session.id}`;
    }
    return "anon";
  }

  function issueToken({ session = null } = {}) {
    const binding = bindingFor(session);
    const nonce = newOpaqueToken(16);
    return Object.freeze({
      token: `${nonce}.${hmac(binding, nonce).toString("base64url")}`,
      binding,
    });
  }

  function verifyToken(token, binding) {
    if (typeof token !== "string") {
      return false;
    }
    const parts = token.split(".");
    if (
      parts.length !== 2 ||
      !noncePattern.test(parts[0]) ||
      !macPattern.test(parts[1])
    ) {
      return false;
    }
    const supplied = Buffer.from(parts[1], "base64url");
    const expected = hmac(binding, parts[0]);
    return (
      supplied.length === expected.length && timingSafeEqual(supplied, expected)
    );
  }

  function setCookie(response, token) {
    if (!tokenPattern.test(token)) {
      throw new Error("CSRF token is invalid.");
    }
    response.appendHeader(
      "Set-Cookie",
      `${cookieName}=${token}; ${attributes}`,
    );
  }

  function clearCookie(response) {
    response.appendHeader(
      "Set-Cookie",
      `${cookieName}=; ${attributes}; Max-Age=0`,
    );
  }

  function rotate(response, session = null) {
    const issued = issueToken({ session });
    setCookie(response, issued.token);
    return issued.token;
  }

  function middleware(request, response, next) {
    response.setHeader("Cache-Control", "no-store");

    const origin = request.headers?.origin;
    const safeMethod = request.method === "GET" || request.method === "HEAD";
    // Node joins duplicate Origin headers with ", ", which fails exact equality.
    if (
      safeMethod
        ? origin !== undefined && origin !== security.publicOrigin
        : origin !== security.publicOrigin
    ) {
      return sendCsrfError(
        response,
        "ORIGIN_INVALID",
        "Request origin is not allowed.",
      );
    }
    if (request.headers?.["sec-fetch-site"] !== "same-origin") {
      return sendCsrfError(
        response,
        "FETCH_SITE_INVALID",
        "Cross-site requests are not allowed.",
      );
    }
    if (request.method === "GET" || request.method === "HEAD") {
      return next();
    }

    const contentType = request.headers?.["content-type"];
    if (
      typeof contentType !== "string" ||
      !jsonContentTypePattern.test(contentType)
    ) {
      return sendCsrfError(
        response,
        "CONTENT_TYPE_INVALID",
        "JSON request body is required.",
      );
    }

    const cookieToken = parseSessionCookie(request.headers?.cookie, cookieName);
    const headerToken = request.headers?.[headerName];
    if (cookieToken === null || !equalStrings(headerToken, cookieToken)) {
      return sendCsrfError(response, "CSRF_INVALID", "CSRF token is invalid.");
    }

    const binding = bindingFor(request.session);
    if (!verifyToken(cookieToken, binding)) {
      return sendCsrfError(response, "CSRF_INVALID", "CSRF token is invalid.");
    }
    request.csrfBinding = binding;
    return next();
  }

  return Object.freeze({
    middleware,
    issueToken,
    verifyToken,
    setCookie,
    clearCookie,
    rotate,
  });
}
