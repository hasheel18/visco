import { dbPool } from "../db/pool.js";

const adminSelect = `SELECT id, email, display_name, password_hash,
                            totp_secret_encrypted, totp_enrolled_at, is_active
                       FROM admins`;
const anyAdminSelect = `SELECT id, email, display_name, password_hash,
                               totp_secret_encrypted, totp_enrolled_at,
                               is_active, deactivated_at
                          FROM admins`;
const firstAdminLockName = "visco_first_admin";

export function createAdminsRepository({ config = null, options = {} } = {}) {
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

  function toUtcString(value) {
    const date = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(date.getTime())) {
      throw new Error("Timestamp is invalid.");
    }
    return date.toISOString().replace("T", " ").replace("Z", "");
  }

  async function findActiveByEmail(email) {
    if (
      typeof email !== "string" ||
      email.trim() === "" ||
      email.length > 255
    ) {
      throw new Error("Admin email is invalid.");
    }

    const [row] = await query(
      `${adminSelect}
        WHERE email = ?
          AND is_active = 1
          AND deactivated_at IS NULL
        LIMIT 1`,
      [email],
    );
    return row ?? null;
  }

  async function findActiveById(id) {
    if (!Number.isSafeInteger(id) || id < 1) {
      throw new Error("Admin identifier is invalid.");
    }

    const [row] = await query(
      `${adminSelect}
        WHERE id = ?
          AND is_active = 1
          AND deactivated_at IS NULL
        LIMIT 1`,
      [id],
    );
    return row ?? null;
  }

  async function countAdmins(connection = null) {
    const [row] = await execute(
      "SELECT COUNT(*) AS total FROM admins",
      [],
      connection,
    );
    return Number(row?.total ?? 0);
  }

  async function insertFirstAdmin(
    { email, displayName, passwordHash, now },
    connection = null,
  ) {
    if (
      typeof email !== "string" ||
      email.trim() === "" ||
      email.length > 255
    ) {
      throw new Error("Admin email is invalid.");
    }
    if (
      typeof displayName !== "string" ||
      displayName.trim() === "" ||
      displayName.length > 150
    ) {
      throw new Error("Admin display name is invalid.");
    }
    if (typeof passwordHash !== "string" || passwordHash.length === 0) {
      throw new Error("Admin password hash is invalid.");
    }
    const createdAt = toUtcString(now);
    const result = await execute(
      `INSERT INTO admins
         (email, display_name, password_hash, is_active, created_at, updated_at)
       SELECT ?, ?, ?, 1, ?, ?
         FROM DUAL
        WHERE NOT EXISTS (SELECT 1 FROM admins)`,
      [email, displayName, passwordHash, createdAt, createdAt],
      connection,
    );
    if (result.affectedRows !== 1) {
      throw new Error("An administrator already exists.");
    }
    return Number(result.insertId);
  }

  async function createFirstAdmin(input) {
    return insertFirstAdmin(input);
  }

  async function withFirstAdminLock(callback) {
    if (injectedConnection) {
      return withLockedConnection(injectedConnection, callback);
    }
    const connection = await dbPool.getPool(config).getConnection();
    try {
      return await withLockedConnection(connection, callback);
    } finally {
      connection.release();
    }
  }

  async function withLockedConnection(connection, callback) {
    const [lockRows] = await connection.query(
      `SELECT GET_LOCK('${firstAdminLockName}', 5) AS acquired`,
    );
    if (Number(lockRows?.[0]?.acquired ?? 0) !== 1) {
      throw new Error("Could not acquire first-admin lock.");
    }
    try {
      return await callback({
        countAdmins: () => countAdmins(connection),
        createFirstAdmin: (input) => insertFirstAdmin(input, connection),
      });
    } finally {
      await connection.query(`SELECT RELEASE_LOCK('${firstAdminLockName}')`);
    }
  }

  async function findAnyById(id) {
    if (!Number.isSafeInteger(id) || id < 1) {
      throw new Error("Admin identifier is invalid.");
    }
    const [row] = await query(
      `${anyAdminSelect}
        WHERE id = ?
        LIMIT 1`,
      [id],
    );
    return row ?? null;
  }

  async function savePendingTotpSecret({
    adminId,
    secretBlob,
    now,
    connection = null,
  }) {
    if (!Number.isSafeInteger(adminId) || adminId < 1) {
      throw new Error("Admin identifier is invalid.");
    }
    if (!Buffer.isBuffer(secretBlob) || secretBlob.length === 0) {
      throw new Error("TOTP secret blob is invalid.");
    }
    const updatedAt = toUtcString(now);
    const result = await execute(
      `UPDATE admins
          SET totp_secret_encrypted = ?, totp_enrolled_at = NULL,
              updated_at = ?
        WHERE id = ?
          AND is_active = 1
          AND deactivated_at IS NULL
          AND totp_enrolled_at IS NULL
          AND totp_secret_encrypted IS NULL`,
      [secretBlob, updatedAt, adminId],
      connection,
    );
    return result.affectedRows === 1;
  }

  async function confirmTotpEnrollment({ adminId, at, connection = null }) {
    if (!Number.isSafeInteger(adminId) || adminId < 1) {
      throw new Error("Admin identifier is invalid.");
    }
    const updatedAt = toUtcString(at);
    const result = await execute(
      `UPDATE admins
          SET totp_enrolled_at = ?, updated_at = ?
        WHERE id = ?
          AND is_active = 1
          AND deactivated_at IS NULL
          AND totp_enrolled_at IS NULL
          AND totp_secret_encrypted IS NOT NULL`,
      [updatedAt, updatedAt, adminId],
      connection,
    );
    return result.affectedRows === 1;
  }

  return Object.freeze({
    findActiveByEmail,
    findActiveById,
    countAdmins,
    createFirstAdmin,
    withFirstAdminLock,
    findAnyById,
    savePendingTotpSecret,
    confirmTotpEnrollment,
  });
}
