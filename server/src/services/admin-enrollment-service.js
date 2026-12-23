import { dbPool } from "../db/pool.js";
import { withTransaction } from "../db/transaction.js";
import {
  verifyChallenge,
  signChallenge,
  newChallengeId,
} from "../security/challenges.js";
import { normalizeEmail } from "../security/identifiers.js";
import { hashPassword, verifyPassword } from "../security/password.js";
import { hashToken } from "../security/tokens.js";
import {
  generateTotpSecret,
  verifyTotpCode,
  buildOtpauthUri,
} from "../security/totp.js";
import {
  decryptTotpSecret,
  encryptTotpSecret,
} from "../security/totp-crypto.js";
import { renderEnrollmentQr } from "../security/qr.js";
import { AuthError } from "./auth-service.js";

const enrollmentLifetimeMs = 5 * 60 * 1000;

function requireKey(value, name) {
  if (!Buffer.isBuffer(value) || value.length !== 32) {
    throw new AuthError("SECURITY_CONFIG", 500, `${name} is not configured.`);
  }
  return value;
}

export function createAdminEnrollmentService({
  adminsRepository,
  sessionRepository,
  security,
  now = () => new Date(),
  primitives = {},
  transaction = null,
} = {}) {
  if (
    !adminsRepository ||
    typeof adminsRepository.findAnyById !== "function" ||
    typeof adminsRepository.savePendingTotpSecret !== "function" ||
    typeof adminsRepository.confirmTotpEnrollment !== "function"
  ) {
    throw new Error("An admins repository is required.");
  }
  if (
    !sessionRepository ||
    typeof sessionRepository.createPending !== "function" ||
    typeof sessionRepository.consumePendingByHash !== "function" ||
    typeof sessionRepository.findByTokenHash !== "function"
  ) {
    throw new Error("An admin sessions repository is required.");
  }
  const challengeKey = requireKey(security?.challengeKey, "CHALLENGE_KEY");
  const totpKey = requireKey(
    security?.totpEncryptionKey,
    "TOTP_ENCRYPTION_KEY",
  );

  const verify = primitives.verifyChallenge ?? verifyChallenge;
  const sign = primitives.signChallenge ?? signChallenge;
  const newJti = primitives.newChallengeId ?? newChallengeId;
  const hash = primitives.hashToken ?? hashToken;
  const verifyPasswordFn = primitives.verifyPassword ?? verifyPassword;
  const hashPasswordFn = primitives.hashPassword ?? hashPassword;
  const generateSecret = primitives.generateTotpSecret ?? generateTotpSecret;
  const encrypt = primitives.encryptTotpSecret ?? encryptTotpSecret;
  const decrypt = primitives.decryptTotpSecret ?? decryptTotpSecret;
  const checkTotp = primitives.verifyTotpCode ?? verifyTotpCode;
  const buildUri = primitives.buildOtpauthUri ?? buildOtpauthUri;
  const renderQr = primitives.renderEnrollmentQr ?? renderEnrollmentQr;
  const runTransaction =
    transaction ??
    ((callback) =>
      withTransaction(callback, undefined, {
        getConnection: async () => dbPool.getPool().getConnection(),
      }));

  let dummyHashPromise = null;
  function dummyHash() {
    if (dummyHashPromise === null) {
      dummyHashPromise = hashPasswordFn(hash("enrollment-dummy-password"));
    }
    return dummyHashPromise;
  }

  function signedEnrollmentChallenge(adminId, atSeconds) {
    return sign(
      {
        p: "initial_enrollment",
        a: adminId,
        j: newJti(),
        iat: atSeconds,
        exp: atSeconds + Math.floor(enrollmentLifetimeMs / 1000),
      },
      challengeKey,
    );
  }

  async function start({ token, email, password } = {}) {
    if (
      typeof token !== "string" ||
      token.length === 0 ||
      typeof email !== "string" ||
      typeof password !== "string"
    ) {
      throw new AuthError(
        "ENROLLMENT_INVALID",
        401,
        "Enrollment invitation is invalid.",
      );
    }

    let payload;
    try {
      payload = verify(token, challengeKey, ["initial_enrollment"]);
    } catch (error) {
      throw new AuthError(
        /expired/i.test(error?.message ?? "")
          ? "ENROLLMENT_EXPIRED"
          : "ENROLLMENT_INVALID",
        401,
        "Enrollment invitation is invalid.",
      );
    }

    const normalizedEmail = normalizeEmail(email);
    const admin = await adminsRepository.findAnyById(payload.a);
    const eligible =
      Boolean(admin) &&
      admin.email.toLowerCase() === normalizedEmail &&
      admin.is_active === 1 &&
      admin.deactivated_at == null &&
      admin.totp_enrolled_at == null &&
      admin.totp_secret_encrypted == null;
    const storedHash = eligible ? admin.password_hash : await dummyHash();
    const validPassword = await verifyPasswordFn(storedHash, password);
    if (!eligible || !validPassword) {
      throw new AuthError(
        "ENROLLMENT_INVALID",
        401,
        "Enrollment invitation is invalid.",
      );
    }

    const at = now();
    const atSeconds = Math.floor(at.getTime() / 1000);
    const confirmChallenge = signedEnrollmentChallenge(admin.id, atSeconds);
    const expiresAt = new Date(
      (atSeconds + Math.floor(enrollmentLifetimeMs / 1000)) * 1000,
    );
    const secret = generateSecret();
    const secretBlob = encrypt(Buffer.from(secret), totpKey);

    // Transaction A: invitation consumption, secret storage and confirmation
    // challenge creation succeed or roll back together.
    await runTransaction(async (connection) => {
      const consumed = await sessionRepository.consumePendingByHash({
        tokenHash: hash(token),
        adminId: admin.id,
        at,
        connection,
      });
      if (consumed !== true) {
        throw new AuthError(
          "ENROLLMENT_CONSUMED",
          401,
          "Enrollment invitation is no longer valid.",
        );
      }
      const saved = await adminsRepository.savePendingTotpSecret({
        adminId: admin.id,
        secretBlob,
        now: at,
        connection,
      });
      if (saved !== true) {
        throw new AuthError(
          "ENROLLMENT_CONFLICT",
          409,
          "Enrollment could not be started.",
        );
      }
      await sessionRepository.createPending({
        adminId: admin.id,
        tokenHash: hash(confirmChallenge),
        expiresAt,
        lastActivityAt: new Date(atSeconds * 1000),
        connection,
      });
    });

    const otpauthUri = buildUri({ accountName: admin.email, secret });
    const qrSvg = await renderQr(otpauthUri);
    return Object.freeze({ confirmChallenge, otpauthUri, qrSvg, expiresAt });
  }

  async function complete({ confirmChallenge, code } = {}) {
    if (typeof confirmChallenge !== "string" || typeof code !== "string") {
      throw new AuthError(
        "ENROLLMENT_INVALID",
        401,
        "Enrollment invitation is invalid.",
      );
    }
    let payload;
    try {
      payload = verify(confirmChallenge, challengeKey, ["initial_enrollment"]);
    } catch (error) {
      throw new AuthError(
        /expired/i.test(error?.message ?? "")
          ? "ENROLLMENT_EXPIRED"
          : "ENROLLMENT_INVALID",
        401,
        "Enrollment invitation is invalid.",
      );
    }
    const admin = await adminsRepository.findAnyById(payload.a);
    if (
      !admin ||
      admin.id !== payload.a ||
      admin.is_active !== 1 ||
      admin.deactivated_at != null ||
      admin.totp_enrolled_at != null ||
      !Buffer.isBuffer(admin.totp_secret_encrypted) ||
      admin.totp_secret_encrypted.length === 0
    ) {
      throw new AuthError(
        "ENROLLMENT_INVALID",
        401,
        "Enrollment invitation is invalid.",
      );
    }

    const at = now();
    const pending = await sessionRepository.findByTokenHash(
      hash(confirmChallenge),
    );
    if (
      !pending ||
      pending.adminId !== admin.id ||
      pending.revokedAt != null ||
      pending.totpVerifiedAt != null ||
      new Date(pending.expiresAt).getTime() <= at.getTime()
    ) {
      throw new AuthError(
        "ENROLLMENT_CONSUMED",
        401,
        "Enrollment invitation is no longer valid.",
      );
    }

    let secret;
    try {
      secret = decrypt(admin.totp_secret_encrypted, totpKey).toString("utf8");
    } catch {
      throw new AuthError("TOTP_INVALID", 401, "TOTP code is invalid.");
    }
    let valid = false;
    try {
      valid = (await checkTotp({ secret, code })) === true;
    } catch {
      valid = false;
    }
    if (!valid) {
      throw new AuthError("TOTP_INVALID", 401, "TOTP code is invalid.");
    }

    // Transaction B: enrollment confirmation and confirmation-challenge
    // consumption succeed or roll back together.
    await runTransaction(async (connection) => {
      const confirmed = await adminsRepository.confirmTotpEnrollment({
        adminId: admin.id,
        at,
        connection,
      });
      if (confirmed !== true) {
        throw new AuthError(
          "ENROLLMENT_CONFLICT",
          409,
          "Enrollment could not be completed.",
        );
      }
      const consumed = await sessionRepository.consumePendingByHash({
        tokenHash: hash(confirmChallenge),
        adminId: admin.id,
        at,
        connection,
      });
      if (consumed !== true) {
        throw new AuthError(
          "ENROLLMENT_CONSUMED",
          401,
          "Enrollment invitation is no longer valid.",
        );
      }
    });
    return Object.freeze({ enrolled: true });
  }

  return Object.freeze({ start, complete });
}
