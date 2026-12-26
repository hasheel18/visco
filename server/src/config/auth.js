import { loadDbConfig } from "./index.js";
import { loadSecurityConfig } from "./security.js";

import { createAuthController } from "../controllers/auth.js";
import { createSessionMiddleware } from "../middleware/session.js";
import { createCsrfProtection } from "../middleware/csrf.js";
import { createAdminSessionsRepository } from "../repositories/admin-sessions.js";
import { createAdminsRepository } from "../repositories/admins.js";
import { createAuthLoginAttemptsRepository } from "../repositories/auth-login-attempts.js";
import { createAuthRouter } from "../routes/auth.js";
import { createAuthService } from "../services/auth-service.js";
import { createAdminEnrollmentService } from "../services/admin-enrollment-service.js";
import { createAuthThrottle } from "../services/auth-throttle.js";
import { createSessionService } from "../services/session-service.js";

const requiredKeys = [
  ["challengeKey", "CHALLENGE_KEY"],
  ["totpEncryptionKey", "TOTP_ENCRYPTION_KEY"],
  ["throttleKey", "THROTTLE_KEY"],
];

export function loadAuthEnabled(env = process.env) {
  const raw = env?.AUTH_ENABLED;
  const value =
    raw === undefined || String(raw).trim() === ""
      ? null
      : String(raw).trim().toLowerCase();
  const environment = String(env?.NODE_ENV ?? "development").toLowerCase();

  if (environment === "production") {
    if (value !== "true") {
      throw new Error("AUTH_ENABLED=true is required in production.");
    }
    return true;
  }
  if (value === null) {
    return false;
  }
  if (value === "true") {
    return true;
  }
  if (value === "false") {
    return false;
  }
  throw new Error("AUTH_ENABLED must be true or false.");
}

/**
 * Compose the authentication stack from validated environment configuration.
 * The runtime DML config is passed only to repositories; the single security
 * object is shared so G2's defensive key copies stay consistent. Pool creation
 * remains lazy inside dbPool and no connectivity check is performed here.
 */
export function createAuthStack({
  env = process.env,
  repositories = {},
  transaction = null,
} = {}) {
  const dbConfig = loadDbConfig(env);
  const security = loadSecurityConfig(env);

  for (const [property, name] of requiredKeys) {
    if (
      !Buffer.isBuffer(security[property]) ||
      security[property].length !== 32
    ) {
      throw new Error(`${name} is required when authentication is enabled.`);
    }
  }

  const adminsRepository =
    repositories.adminsRepository ??
    createAdminsRepository({ config: dbConfig });
  const attemptsRepository =
    repositories.attemptsRepository ??
    createAuthLoginAttemptsRepository({ config: dbConfig });
  const sessionRepository =
    repositories.sessionRepository ??
    createAdminSessionsRepository({ config: dbConfig });

  const throttle = createAuthThrottle({
    repository: attemptsRepository,
    security,
  });
  const sessionService = createSessionService({
    repository: sessionRepository,
    security,
  });
  const sessionMiddleware = createSessionMiddleware({
    service: sessionService,
    security,
  });
  const csrf = createCsrfProtection({ security });
  const authService = createAuthService({
    adminsRepository,
    throttle,
    sessionService,
    security,
  });
  const enrollmentSupported =
    typeof adminsRepository.findAnyById === "function" &&
    typeof adminsRepository.savePendingTotpSecret === "function" &&
    typeof adminsRepository.confirmTotpEnrollment === "function" &&
    typeof sessionRepository.consumePendingByHash === "function" &&
    typeof sessionRepository.findByTokenHash === "function";
  const enrollmentService = enrollmentSupported
    ? createAdminEnrollmentService({
        adminsRepository,
        sessionRepository,
        security,
        transaction,
      })
    : null;
  const controller = createAuthController({
    csrf,
    authService,
    enrollmentService,
    security,
  });
  const authRouter = createAuthRouter({ controller });

  return Object.freeze({
    security,
    sessionMiddleware,
    csrf,
    csrfMiddleware: csrf.middleware,
    authRouter,
  });
}
