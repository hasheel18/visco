import {
  ABSOLUTE_LIFETIME_MS,
  CHALLENGE_LIFETIME_MS,
  INACTIVITY_TIMEOUT_MS,
} from "../config/session.js";
import {
  newChallengeId,
  signChallenge,
  verifyChallenge,
} from "../security/challenges.js";
import { hashToken, newOpaqueToken, tokensEqual } from "../security/tokens.js";
import { verifyTotpCode } from "../security/totp.js";
import { decryptTotpSecret } from "../security/totp-crypto.js";

export class SessionError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "SessionError";
    this.code = code;
  }
}

function requireKey(value, label) {
  if (!Buffer.isBuffer(value) || value.length !== 32) {
    throw new SessionError(
      "SECURITY_CONFIG",
      `${label} must be a 32-byte key.`,
    );
  }
  return value;
}

/** The only session representation leaving this module: no token or hash. */
function safeSession(row, overrides = {}) {
  return Object.freeze({
    id: overrides.id ?? row.id ?? null,
    adminId: overrides.adminId ?? row.adminId ?? row.admin_id ?? null,
    totpVerifiedAt: overrides.totpVerifiedAt ?? row.totpVerifiedAt ?? null,
    lastActivityAt: overrides.lastActivityAt ?? row.lastActivityAt ?? null,
    expiresAt: overrides.expiresAt ?? row.expiresAt ?? null,
  });
}

export function createSessionService({
  repository,
  security,
  now = () => new Date(),
  primitives = {},
} = {}) {
  if (!repository || typeof repository.createPending !== "function") {
    throw new Error("A session repository is required.");
  }

  const sign = primitives.signChallenge ?? signChallenge;
  const verify = primitives.verifyChallenge ?? verifyChallenge;
  const newJti = primitives.newChallengeId ?? newChallengeId;
  const makeToken = primitives.newOpaqueToken ?? newOpaqueToken;
  const hash = primitives.hashToken ?? hashToken;
  const equal = primitives.tokensEqual ?? tokensEqual;
  const verifyTotp = primitives.verifyTotpCode ?? verifyTotpCode;
  const decrypt = primitives.decryptTotpSecret ?? decryptTotpSecret;

  function currentNow() {
    const value = now();
    const date = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(date.getTime())) {
      throw new SessionError("CLOCK", "Session clock is invalid.");
    }
    return date;
  }

  function isActive(admin) {
    return (
      Boolean(admin) && (admin.is_active === 1 || admin.is_active === true)
    );
  }

  /**
   * Password verification step: persists a pending row whose token hash is a
   * SHA-256 of the signed challenge. It never returns a session cookie.
   */
  async function issuePendingChallenge({ admin } = {}) {
    if (!admin || !Number.isSafeInteger(admin.id) || admin.id < 1) {
      throw new SessionError("ADMIN_INVALID", "Admin identifier is invalid.");
    }
    if (!isActive(admin)) {
      throw new SessionError("ADMIN_INACTIVE", "Admin is inactive.");
    }
    const challengeKey = requireKey(security?.challengeKey, "CHALLENGE_KEY");

    const issuedAt = currentNow();
    const issuedSeconds = Math.floor(issuedAt.getTime() / 1000);
    const pendingStartedAt = new Date(issuedSeconds * 1000);
    const expiresSeconds =
      issuedSeconds + Math.floor(CHALLENGE_LIFETIME_MS / 1000);
    const expiresAt = new Date(expiresSeconds * 1000);

    let token;
    try {
      token = sign(
        {
          p: "login_verify",
          a: admin.id,
          j: newJti(),
          iat: issuedSeconds,
          exp: expiresSeconds,
        },
        challengeKey,
      );
    } catch {
      throw new SessionError(
        "CHALLENGE_INVALID",
        "Challenge could not be issued.",
      );
    }

    const tokenHash = hash(token);
    const id = await repository.createPending({
      adminId: admin.id,
      tokenHash,
      expiresAt,
      lastActivityAt: pendingStartedAt,
    });

    return Object.freeze({
      challenge: token,
      pending: safeSession({
        id,
        adminId: admin.id,
        totpVerifiedAt: null,
        lastActivityAt: pendingStartedAt,
        expiresAt,
      }),
    });
  }

  /**
   * Authentication boundary: atomically consume a pending challenge and
   * replace its hash with a fresh session hash. The returned token is the only
   * value a caller may put into a cookie, and only after this resolves.
   */
  async function completeTotp({
    challengeToken,
    code,
    admin,
    totpSecretBlob,
  } = {}) {
    const challengeKey = requireKey(security?.challengeKey, "CHALLENGE_KEY");
    const totpKey = requireKey(
      security?.totpEncryptionKey,
      "TOTP_ENCRYPTION_KEY",
    );
    if (typeof challengeToken !== "string" || challengeToken.length === 0) {
      throw new SessionError("CHALLENGE_INVALID", "Challenge is required.");
    }

    let payload;
    try {
      payload = verify(challengeToken, challengeKey, ["login_verify"]);
    } catch (error) {
      const expired = /expired/i.test(error.message);
      throw new SessionError(
        expired ? "CHALLENGE_EXPIRED" : "CHALLENGE_INVALID",
        "Challenge could not be verified.",
      );
    }
    if (
      !admin ||
      !Number.isSafeInteger(admin.id) ||
      admin.id < 1 ||
      payload.a !== admin.id
    ) {
      throw new SessionError(
        "CHALLENGE_INVALID",
        "Challenge does not belong to this admin.",
      );
    }
    if (!isActive(admin)) {
      throw new SessionError("ADMIN_INACTIVE", "Admin is inactive.");
    }
    if (
      admin.totp_enrolled_at == null ||
      !Buffer.isBuffer(totpSecretBlob) ||
      totpSecretBlob.length === 0
    ) {
      throw new SessionError("TOTP_INVALID", "TOTP is not enrolled.");
    }

    let secret;
    try {
      secret = decrypt(totpSecretBlob, totpKey).toString("utf8");
    } catch {
      throw new SessionError(
        "TOTP_INVALID",
        "TOTP secret could not be decrypted.",
      );
    }

    let valid = false;
    try {
      valid = (await verifyTotp({ secret, code })) === true;
    } catch {
      valid = false;
    }
    if (!valid) {
      throw new SessionError("TOTP_INVALID", "TOTP code is invalid.");
    }

    const challengeHash = hash(challengeToken);
    const sessionToken = makeToken(32);
    const sessionHash = hash(sessionToken);
    if (equal(challengeHash, sessionHash)) {
      throw new SessionError("SESSION_INVALID", "Session token collision.");
    }

    const authenticatedAt = currentNow();
    const expiresAt = new Date(
      authenticatedAt.getTime() + ABSOLUTE_LIFETIME_MS,
    );

    const consumed = await repository.consumeChallengeAndAuthenticate({
      challengeHash,
      sessionHash,
      adminId: admin.id,
      totpVerifiedAt: authenticatedAt,
      lastActivityAt: authenticatedAt,
      expiresAt,
      nowAt: authenticatedAt,
    });
    if (consumed !== true) {
      throw new SessionError(
        "CHALLENGE_CONSUMED",
        "Challenge is no longer valid.",
      );
    }

    const stored = await repository.findByTokenHash(sessionHash);
    return Object.freeze({
      token: sessionToken,
      session: safeSession(
        stored ?? {
          adminId: admin.id,
          totpVerifiedAt: authenticatedAt,
          lastActivityAt: authenticatedAt,
          expiresAt,
        },
      ),
    });
  }

  /**
   * Best-effort lazy revocation of a live verified session whose administrator
   * became inactive. Gated by findByTokenHash() so arbitrary invalid tokens
   * never reach the conditional revocation UPDATE.
   */
  async function revokeIfInactive(tokenHash, at) {
    if (
      typeof repository.findByTokenHash !== "function" ||
      typeof repository.revokeInactiveByTokenHash !== "function"
    ) {
      return;
    }
    try {
      const existing = await repository.findByTokenHash(tokenHash);
      if (
        !existing ||
        existing.revokedAt != null ||
        existing.totpVerifiedAt == null
      ) {
        return;
      }
      await repository.revokeInactiveByTokenHash({ tokenHash, at });
    } catch {
      // Cleanup failure must not turn an already-denied request into a 500.
    }
  }

  /** Resolve a verified session token and conditionally extend inactivity. */
  async function resolve(token) {
    if (typeof token !== "string" || token.length === 0) {
      return null;
    }
    const tokenHash = hash(token);
    const at = currentNow();
    const inactivityCutoff = new Date(at.getTime() - INACTIVITY_TIMEOUT_MS);

    const row = await repository.findActiveSessionByHash({
      tokenHash,
      nowAt: at,
      inactivityCutoff,
    });
    if (row === null || row === undefined || row.totpVerifiedAt == null) {
      await revokeIfInactive(tokenHash, at);
      return null;
    }
    if (typeof row.tokenHash === "string" && !equal(row.tokenHash, tokenHash)) {
      return null;
    }

    const touched = await repository.touchActivity({
      id: row.id,
      tokenHash,
      at,
      nowAt: at,
      inactivityCutoff,
    });
    if (touched !== true) {
      await revokeIfInactive(tokenHash, at);
      return null;
    }
    return safeSession(row, { lastActivityAt: at });
  }

  /** Rotate a verified session token without changing absolute expiry. */
  async function rotateSession({ token } = {}) {
    if (typeof token !== "string" || token.length === 0) {
      throw new SessionError("SESSION_INVALID", "Session token is required.");
    }
    const oldHash = hash(token);
    const at = currentNow();
    const inactivityCutoff = new Date(at.getTime() - INACTIVITY_TIMEOUT_MS);
    const row = await repository.findActiveSessionByHash({
      tokenHash: oldHash,
      nowAt: at,
      inactivityCutoff,
    });
    if (row === null || row === undefined || row.totpVerifiedAt == null) {
      throw new SessionError("SESSION_INVALID", "Session is not active.");
    }

    const newToken = makeToken(32);
    const newHash = hash(newToken);
    const rotated = await repository.rotate({
      id: row.id,
      oldHash,
      newHash,
      at,
      nowAt: at,
    });
    if (rotated !== true) {
      throw new SessionError(
        "SESSION_CONFLICT",
        "Session changed concurrently.",
      );
    }
    return Object.freeze({
      token: newToken,
      session: safeSession(row, { lastActivityAt: at }),
    });
  }

  async function revokeSession({ token } = {}) {
    if (typeof token !== "string" || token.length === 0) {
      return false;
    }
    const row = await repository.findByTokenHash(hash(token));
    if (row === null || row === undefined) {
      return false;
    }
    return repository.revoke({ id: row.id, at: currentNow() });
  }

  async function revokeAllForAdmin({ adminId } = {}) {
    return repository.revokeAllForAdmin({ adminId, at: currentNow() });
  }

  return Object.freeze({
    issuePendingChallenge,
    completeTotp,
    resolve,
    rotateSession,
    revokeSession,
    revokeAllForAdmin,
  });
}
