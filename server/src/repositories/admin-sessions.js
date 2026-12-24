import { dbPool } from "../db/pool.js";
import { withTransaction } from "../db/transaction.js";

const tokenHashPattern = /^[0-9a-f]{64}$/;

function requireTokenHash(value) {
  if (typeof value !== "string" || !tokenHashPattern.test(value)) {
    throw new Error("Token hash must be 64 hexadecimal characters.");
  }
  return value;
}

/**
 * mysql2 binds JS Date values in local time unless the pool is configured for
 * UTC, so all timestamps are passed as explicit UTC DATETIME strings.
 */
function toUtcString(value) {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new Error("Timestamp is invalid.");
  }
  return date.toISOString().replace("T", " ").replace("Z", "");
}

export function createAdminSessionsRepository({
  config = null,
  options = {},
} = {}) {
  const injectedConnection = options.connection ?? null;

  async function query(sql, params) {
    if (injectedConnection) {
      const result = await injectedConnection.query(sql, params);
      return Array.isArray(result) ? result[0] : result;
    }
    const [rows] = await dbPool.getPool(config).query(sql, params);
    return rows;
  }

  async function execute(sql, params, connection = null) {
    if (connection) {
      const [result] = await connection.query(sql, params);
      return result;
    }
    return query(sql, params);
  }

  function transaction(callback) {
    return withTransaction(callback, config, {
      getConnection: injectedConnection
        ? async () => injectedConnection
        : async () => dbPool.getPool(config).getConnection(),
    });
  }

  async function createPending({
    adminId,
    tokenHash,
    expiresAt,
    lastActivityAt,
    connection = null,
  }) {
    requireTokenHash(tokenHash);
    if (!Number.isSafeInteger(adminId) || adminId < 1) {
      throw new Error("Admin identifier is invalid.");
    }
    const result = await execute(
      `INSERT INTO admin_sessions
         (admin_id, session_token_hash, expires_at, last_activity_at, totp_verified_at, revoked_at)
       VALUES (?, ?, ?, ?, NULL, NULL)`,
      [adminId, tokenHash, toUtcString(expiresAt), toUtcString(lastActivityAt)],
      connection,
    );
    return Number(result.insertId);
  }

  async function findByTokenHash(tokenHash, connection = null) {
    const [row] = await execute(
      `SELECT id, admin_id AS adminId, session_token_hash AS tokenHash,
              expires_at AS expiresAt, last_activity_at AS lastActivityAt,
              totp_verified_at AS totpVerifiedAt, revoked_at AS revokedAt
         FROM admin_sessions
        WHERE session_token_hash = ?
        LIMIT 1`,
      [requireTokenHash(tokenHash)],
      connection,
    );
    return row ?? null;
  }

  async function findActiveSessionByHash({
    tokenHash,
    nowAt,
    inactivityCutoff,
  }) {
    const [row] = await query(
      `SELECT s.id, admin_id AS adminId, session_token_hash AS tokenHash,
              expires_at AS expiresAt, last_activity_at AS lastActivityAt,
              totp_verified_at AS totpVerifiedAt
         FROM admin_sessions s
        INNER JOIN admins a ON a.id = s.admin_id
        WHERE session_token_hash = ?
          AND revoked_at IS NULL
          AND totp_verified_at IS NOT NULL
          AND expires_at > ?
          AND last_activity_at >= ?
          AND a.is_active = 1
          AND a.deactivated_at IS NULL
        LIMIT 1`,
      [
        requireTokenHash(tokenHash),
        toUtcString(nowAt),
        toUtcString(inactivityCutoff),
      ],
    );
    return row ?? null;
  }

  async function touchActivity({ id, tokenHash, at, nowAt, inactivityCutoff }) {
    const result = await query(
      `UPDATE admin_sessions s
          INNER JOIN admins a ON a.id = s.admin_id
          SET last_activity_at = GREATEST(last_activity_at, ?)
        WHERE s.id = ?
          AND session_token_hash = ?
          AND revoked_at IS NULL
          AND totp_verified_at IS NOT NULL
          AND expires_at > ?
          AND last_activity_at >= ?
          AND a.is_active = 1
          AND a.deactivated_at IS NULL`,
      [
        toUtcString(at),
        id,
        requireTokenHash(tokenHash),
        toUtcString(nowAt),
        toUtcString(inactivityCutoff),
      ],
    );
    return result.affectedRows === 1;
  }

  async function consumeChallengeAndAuthenticate({
    challengeHash,
    sessionHash,
    adminId,
    totpVerifiedAt,
    lastActivityAt,
    expiresAt,
    nowAt,
  }) {
    requireTokenHash(challengeHash);
    requireTokenHash(sessionHash);
    return transaction(async (activeConnection) => {
      const [result] = await activeConnection.query(
        `UPDATE admin_sessions s
            INNER JOIN admins a ON a.id = s.admin_id
            SET session_token_hash = ?, totp_verified_at = ?,
                last_activity_at = ?, expires_at = ?
          WHERE session_token_hash = ?
            AND admin_id = ?
            AND totp_verified_at IS NULL
            AND revoked_at IS NULL
            AND expires_at > ?
            AND a.is_active = 1
            AND a.deactivated_at IS NULL`,
        [
          sessionHash,
          toUtcString(totpVerifiedAt),
          toUtcString(lastActivityAt),
          toUtcString(expiresAt),
          challengeHash,
          adminId,
          toUtcString(nowAt),
        ],
      );
      return result.affectedRows === 1;
    });
  }

  async function rotate({ id, oldHash, newHash, at, nowAt }) {
    requireTokenHash(oldHash);
    requireTokenHash(newHash);
    return transaction(async (activeConnection) => {
      const [result] = await activeConnection.query(
        `UPDATE admin_sessions s
            INNER JOIN admins a ON a.id = s.admin_id
            SET session_token_hash = ?, last_activity_at = ?
          WHERE s.id = ?
            AND session_token_hash = ?
            AND revoked_at IS NULL
            AND totp_verified_at IS NOT NULL
            AND expires_at > ?
            AND a.is_active = 1
            AND a.deactivated_at IS NULL`,
        [newHash, toUtcString(at), id, oldHash, toUtcString(nowAt)],
      );
      return result.affectedRows === 1;
    });
  }

  async function revoke({ id, at }) {
    const result = await query(
      `UPDATE admin_sessions
          SET revoked_at = ?
        WHERE id = ? AND revoked_at IS NULL`,
      [toUtcString(at), id],
    );
    return result.affectedRows === 1;
  }

  async function revokeAllForAdmin({ adminId, at }) {
    const result = await query(
      `UPDATE admin_sessions
          SET revoked_at = ?
        WHERE admin_id = ? AND revoked_at IS NULL`,
      [toUtcString(at), adminId],
    );
    return result.affectedRows;
  }

  /**
   * Lazy revocation on inactive-admin detection. The caller gates this with
   * findByTokenHash() so arbitrary invalid tokens never reach this UPDATE.
   */
  async function revokeInactiveByTokenHash({ tokenHash, at }) {
    const result = await query(
      `UPDATE admin_sessions s
          INNER JOIN admins a ON a.id = s.admin_id
          SET revoked_at = ?
        WHERE session_token_hash = ?
          AND s.revoked_at IS NULL
          AND s.totp_verified_at IS NOT NULL
          AND s.expires_at > ?
          AND (a.is_active = 0 OR a.deactivated_at IS NOT NULL)`,
      [toUtcString(at), requireTokenHash(tokenHash), toUtcString(at)],
    );
    return result.affectedRows === 1;
  }

  async function consumePendingByHash({
    tokenHash,
    adminId,
    at,
    connection = null,
  }) {
    const result = await execute(
      `UPDATE admin_sessions
          SET revoked_at = ?
        WHERE session_token_hash = ?
          AND admin_id = ?
          AND totp_verified_at IS NULL
          AND revoked_at IS NULL
          AND expires_at > ?`,
      [toUtcString(at), requireTokenHash(tokenHash), adminId, toUtcString(at)],
      connection,
    );
    return result.affectedRows === 1;
  }

  return Object.freeze({
    createPending,
    consumePendingByHash,
    findByTokenHash,
    findActiveSessionByHash,
    touchActivity,
    consumeChallengeAndAuthenticate,
    rotate,
    revoke,
    revokeAllForAdmin,
    revokeInactiveByTokenHash,
  });
}
