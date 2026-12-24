import { verifyChallenge } from "../security/challenges.js";
import { normalizeEmail } from "../security/identifiers.js";
import { hashPassword, verifyPassword } from "../security/password.js";
import { newOpaqueToken } from "../security/tokens.js";
import { decryptTotpSecret } from "../security/totp-crypto.js";
import { verifyTotpCode } from "../security/totp.js";

export class AuthError extends Error {
  constructor(code, status, message) {
    super(message);
    this.name = "AuthError";
    this.code = code;
    this.status = status;
  }
}

function requireKey(value, label) {
  if (!Buffer.isBuffer(value) || value.length !== 32) {
    throw new AuthError("SECURITY_CONFIG", 500, `${label} is not configured.`);
  }
  return value;
}

function isActive(admin) {
  return Boolean(admin) && (admin.is_active === 1 || admin.is_active === true);
}

export function createAuthService({
  adminsRepository,
  throttle,
  sessionService,
  security,
  primitives = {},
} = {}) {
  if (
    !adminsRepository ||
    typeof adminsRepository.findActiveByEmail !== "function" ||
    typeof adminsRepository.findActiveById !== "function"
  ) {
    throw new Error("An admins repository is required.");
  }
  if (!throttle || typeof throttle.assertLoginAllowed !== "function") {
    throw new Error("An auth throttle is required.");
  }
  if (
    !sessionService ||
    typeof sessionService.issuePendingChallenge !== "function" ||
    typeof sessionService.completeTotp !== "function"
  ) {
    throw new Error("A session service is required.");
  }
  const challengeKey = requireKey(security?.challengeKey, "CHALLENGE_KEY");
  const totpEncryptionKey = requireKey(
    security?.totpEncryptionKey,
    "TOTP_ENCRYPTION_KEY",
  );

  const verify = primitives.verifyChallenge ?? verifyChallenge;
  const decrypt = primitives.decryptTotpSecret ?? decryptTotpSecret;
  const checkTotp = primitives.verifyTotpCode ?? verifyTotpCode;
  const verifyPasswordFn = primitives.verifyPassword ?? verifyPassword;
  const hashPasswordFn = primitives.hashPassword ?? hashPassword;
  const makeToken = primitives.newOpaqueToken ?? newOpaqueToken;

  let dummyHashPromise = null;
  function dummyHash() {
    if (dummyHashPromise === null) {
      dummyHashPromise = hashPasswordFn(makeToken(32));
    }
    return dummyHashPromise;
  }

  async function login({ email, password, ip } = {}) {
    const normalizedEmail = normalizeEmail(email);
    await throttle.assertLoginAllowed({
      email: normalizedEmail,
      ip,
    });
    const admin = await adminsRepository.findActiveByEmail(normalizedEmail);
    const active = isActive(admin);
    const storedHash = active ? admin.password_hash : await dummyHash();
    const valid = await verifyPasswordFn(storedHash, password);

    if (!active || !valid) {
      await throttle.recordLoginFailure({ email: normalizedEmail, ip });
      throw new AuthError(
        "INVALID_CREDENTIALS",
        401,
        "Invalid email or password.",
      );
    }

    // Post-verification check prevents an in-flight lockout from issuing a challenge.
    const freshSnapshot = await throttle.assertLoginAllowed({
      email: normalizedEmail,
      ip,
    });
    await throttle.resetLoginOnSuccess({
      email: normalizedEmail,
      ip,
      snapshot: freshSnapshot,
    });
    const { challenge, pending } = await sessionService.issuePendingChallenge({
      admin,
    });
    return Object.freeze({ challenge, expiresAt: pending.expiresAt });
  }

  async function verifyTotp({ challenge, code, ip } = {}) {
    if (typeof challenge !== "string" || typeof code !== "string") {
      throw new AuthError(
        "CHALLENGE_INVALID",
        401,
        "Challenge could not be verified.",
      );
    }

    // 1. Validate the signed challenge and identify the administrator.
    let payload;
    try {
      payload = verify(challenge, challengeKey, ["login_verify"]);
    } catch (error) {
      throw new AuthError(
        /expired/i.test(error?.message ?? "")
          ? "CHALLENGE_EXPIRED"
          : "CHALLENGE_INVALID",
        401,
        "Challenge could not be verified.",
      );
    }
    const admin = await adminsRepository.findActiveById(payload.a);
    if (!isActive(admin) || admin.id !== payload.a) {
      throw new AuthError(
        "CHALLENGE_INVALID",
        401,
        "Challenge could not be verified.",
      );
    }

    const subjects = { email: admin.email, ip, challenge };

    // 2. Check TOTP throttling before touching the encrypted secret.
    await throttle.assertTotpAllowed(subjects);

    // 3. Decrypt the TOTP secret with G3.
    let secret;
    try {
      secret = decrypt(admin.totp_secret_encrypted, totpEncryptionKey).toString(
        "utf8",
      );
    } catch {
      await throttle.recordTotpFailure(subjects);
      throw new AuthError("TOTP_INVALID", 401, "TOTP code is invalid.");
    }

    // 4. Verify the TOTP code with G3.
    let valid = false;
    try {
      valid = (await checkTotp({ secret, code })) === true;
    } catch {
      valid = false;
    }

    // 5. Record a TOTP failure in the separate TOTP namespace.
    if (!valid) {
      await throttle.recordTotpFailure(subjects);
      throw new AuthError("TOTP_INVALID", 401, "TOTP code is invalid.");
    }

    // 6. Obtain a fresh snapshot after verification, BEFORE G4 session creation.
    const freshSnapshot = await throttle.assertTotpAllowed(subjects);

    // 7. G4 independently verifies and atomically consumes the pending challenge.
    const result = await sessionService.completeTotp({
      challengeToken: challenge,
      code,
      admin,
      totpSecretBlob: admin.totp_secret_encrypted,
    });

    // 8. Snapshot-guarded reset preserves newer concurrent failures.
    await throttle.resetTotpOnSuccess({ ...subjects, snapshot: freshSnapshot });

    // 9. Return only the G4 session token and safe DTO.
    return Object.freeze({ token: result.token, session: result.session });
  }

  async function logout({ token } = {}) {
    if (typeof token !== "string" || token.length === 0) {
      return false;
    }
    return sessionService.revokeSession({ token });
  }

  return Object.freeze({ login, verifyTotp, logout });
}
