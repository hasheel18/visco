import { loadSecurityConfig } from "./security.js";

/**
 * Approved M2-0 session policy. These are non-secret constants and flags;
 * cookie attributes are derived from validated runtime configuration so a
 * caller cannot accidentally weaken them.
 */
export const SESSION_COOKIE_NAME = "visco_session";
export const INACTIVITY_TIMEOUT_MS = 30 * 60 * 1000;
export const ABSOLUTE_LIFETIME_MS = 12 * 60 * 60 * 1000;
export const CHALLENGE_LIFETIME_MS = 5 * 60 * 1000;
export const SESSION_COOKIE_MAX_LENGTH = 512;

/**
 * Derive cookie flags from the already validated G2 configuration. G2 requires
 * an https PUBLIC_ORIGIN in production, so Secure cannot silently fall back to
 * the development default there.
 */
export function buildCookieOptions(security = loadSecurityConfig()) {
  const publicOrigin = security?.publicOrigin;
  if (typeof publicOrigin !== "string" || publicOrigin.length === 0) {
    throw new Error("Validated PUBLIC_ORIGIN is required for session cookies.");
  }

  const secure = publicOrigin.startsWith("https:");
  if (security?.environment === "production" && !secure) {
    throw new Error("Secure sessions require an https PUBLIC_ORIGIN.");
  }

  return Object.freeze({
    path: "/",
    httpOnly: true,
    sameSite: "lax",
    secure,
  });
}
