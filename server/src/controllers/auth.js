import { buildCookieOptions, SESSION_COOKIE_NAME } from "../config/session.js";
import {
  parseSessionCookie,
  serializeClearCookie,
  serializeSessionCookie,
} from "../middleware/cookie.js";
import { hasVerifiedSession } from "../middleware/session.js";
import { AuthError } from "../services/auth-service.js";
import { ThrottleError } from "../services/auth-throttle.js";
import { SessionError } from "../services/session-service.js";
import {
  validateEnrollmentStart,
  validateEnrollmentVerify,
  validateLogin,
  validateLogout,
  validateTotp,
  ValidationError,
} from "../validators/auth.js";

function sendJson(response, status, code, message) {
  return response.status(status).json({ error: { code, message } });
}

function sendError(response, error) {
  if (error instanceof ThrottleError) {
    if (error.code === "RATE_LIMITED") {
      response.setHeader(
        "Retry-After",
        String(Math.max(1, Math.ceil(error.retryAfterSeconds ?? 1))),
      );
      return sendJson(
        response,
        429,
        "RATE_LIMITED",
        "Too many failed attempts.",
      );
    }
    return sendJson(
      response,
      500,
      "INTERNAL_ERROR",
      "An unexpected error occurred.",
    );
  }

  if (error instanceof ValidationError) {
    return sendJson(response, 400, error.code, error.message);
  }

  if (error instanceof AuthError) {
    if (error.status >= 500) {
      return sendJson(
        response,
        500,
        "INTERNAL_ERROR",
        "An unexpected error occurred.",
      );
    }
    return sendJson(response, error.status, error.code, error.message);
  }

  if (error instanceof SessionError) {
    switch (error.code) {
      case "CHALLENGE_EXPIRED":
        return sendJson(
          response,
          401,
          "CHALLENGE_EXPIRED",
          "Challenge has expired.",
        );
      case "SESSION_CONFLICT":
        return sendJson(
          response,
          409,
          "SESSION_CONFLICT",
          "Session changed concurrently.",
        );
      case "ADMIN_INACTIVE":
        return sendJson(
          response,
          401,
          "INVALID_CREDENTIALS",
          "Invalid email or password.",
        );
      case "CHALLENGE_INVALID":
      case "CHALLENGE_CONSUMED":
      case "TOTP_INVALID":
      case "ADMIN_INVALID":
      case "SESSION_INVALID":
        return sendJson(
          response,
          401,
          "CHALLENGE_INVALID",
          "Challenge could not be verified.",
        );
      default:
        return sendJson(
          response,
          500,
          "INTERNAL_ERROR",
          "An unexpected error occurred.",
        );
    }
  }

  return sendJson(
    response,
    500,
    "INTERNAL_ERROR",
    "An unexpected error occurred.",
  );
}

export function createAuthController({
  csrf,
  authService,
  enrollmentService = null,
  security,
  cookieOptions = null,
} = {}) {
  if (!csrf || typeof csrf.rotate !== "function") {
    throw new Error("CSRF protection is required.");
  }
  if (!authService || typeof authService.login !== "function") {
    throw new Error("An auth service is required.");
  }
  const sessionCookieOptions = cookieOptions ?? buildCookieOptions(security);

  return Object.freeze({
    getSession(request, response) {
      const session = hasVerifiedSession(request.session)
        ? request.session
        : null;
      const csrfToken = csrf.rotate(response, session);
      return response.status(200).json({
        authenticated: Boolean(session),
        session,
        csrfToken,
      });
    },

    async login(request, response) {
      try {
        const input = validateLogin(request.body);
        const result = await authService.login({ ...input, ip: request.ip });
        const csrfToken = csrf.rotate(response, null);
        return response.status(200).json({
          challenge: result.challenge,
          expiresAt: result.expiresAt,
          csrfToken,
        });
      } catch (error) {
        csrf.rotate(response, null);
        return sendError(response, error);
      }
    },

    async verifyTotp(request, response) {
      try {
        const input = validateTotp(request.body);
        const result = await authService.verifyTotp({
          ...input,
          ip: request.ip,
        });
        response.appendHeader(
          "Set-Cookie",
          serializeSessionCookie(
            SESSION_COOKIE_NAME,
            result.token,
            sessionCookieOptions,
          ),
        );
        const csrfToken = csrf.rotate(response, result.session);
        return response.status(200).json({
          authenticated: true,
          session: result.session,
          csrfToken,
        });
      } catch (error) {
        csrf.rotate(response, null);
        return sendError(response, error);
      }
    },

    async logout(request, response) {
      try {
        validateLogout(request.body);
        const session = hasVerifiedSession(request.session)
          ? request.session
          : null;
        const token = parseSessionCookie(
          request.headers?.cookie,
          SESSION_COOKIE_NAME,
        );
        if (session && token !== null) {
          await authService.logout({ token });
        }
        response.appendHeader(
          "Set-Cookie",
          serializeClearCookie(SESSION_COOKIE_NAME, sessionCookieOptions),
        );
        const csrfToken = csrf.rotate(response, null);
        return response.status(200).json({
          authenticated: false,
          session: null,
          csrfToken,
        });
      } catch (error) {
        csrf.rotate(response, null);
        return sendError(response, error);
      }
    },

    async enrollmentStart(request, response) {
      try {
        if (!enrollmentService) {
          throw new AuthError(
            "ENROLLMENT_UNAVAILABLE",
            404,
            "Enrollment is not available.",
          );
        }
        const input = validateEnrollmentStart(request.body);
        const result = await enrollmentService.start(input);
        const csrfToken = csrf.rotate(response, null);
        return response.status(200).json({ ...result, csrfToken });
      } catch (error) {
        csrf.rotate(response, null);
        return sendError(response, error);
      }
    },

    async enrollmentVerify(request, response) {
      try {
        if (!enrollmentService) {
          throw new AuthError(
            "ENROLLMENT_UNAVAILABLE",
            404,
            "Enrollment is not available.",
          );
        }
        const input = validateEnrollmentVerify(request.body);
        const result = await enrollmentService.complete(input);
        const csrfToken = csrf.rotate(response, null);
        return response.status(200).json({ ...result, csrfToken });
      } catch (error) {
        csrf.rotate(response, null);
        return sendError(response, error);
      }
    },
  });
}
