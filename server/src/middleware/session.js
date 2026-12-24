import { loadSecurityConfig } from "../config/security.js";
import { SESSION_COOKIE_NAME, buildCookieOptions } from "../config/session.js";
import { parseSessionCookie, serializeClearCookie } from "./cookie.js";

export function hasVerifiedSession(session) {
  return Boolean(session) && session.totpVerifiedAt != null;
}

/**
 * Custom MySQL-backed session middleware. Cookie options come from the
 * validated G2 security configuration unless explicitly supplied; an https
 * origin can never be paired with insecure cookie options.
 */
export function createSessionMiddleware({
  service,
  cookieName = SESSION_COOKIE_NAME,
  security = loadSecurityConfig(),
  cookieOptions = null,
} = {}) {
  if (!service || typeof service.resolve !== "function") {
    throw new Error("A session service is required.");
  }

  const options = cookieOptions ?? buildCookieOptions(security);
  if (
    typeof security?.publicOrigin === "string" &&
    security.publicOrigin.startsWith("https:") &&
    options.secure !== true
  ) {
    throw new Error("Secure cookies are required for an https PUBLIC_ORIGIN.");
  }

  return async function sessionMiddleware(request, response, next) {
    try {
      const header = request.headers?.cookie;
      if (typeof header !== "string" || header.trim() === "") {
        request.session = null;
        return next();
      }

      const token = parseSessionCookie(header, cookieName);
      if (token === null) {
        request.session = null;
        response.setHeader(
          "Set-Cookie",
          serializeClearCookie(cookieName, options),
        );
        return next();
      }

      const session = await service.resolve(token);
      if (!hasVerifiedSession(session)) {
        request.session = null;
        response.setHeader(
          "Set-Cookie",
          serializeClearCookie(cookieName, options),
        );
        return next();
      }

      request.session = session;
      return next();
    } catch (error) {
      return next(error);
    }
  };
}
