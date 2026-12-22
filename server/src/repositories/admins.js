import { dbPool } from "../db/pool.js";

const adminSelect = `SELECT id, email, display_name, password_hash,
                            totp_secret_encrypted, totp_enrolled_at, is_active
                       FROM admins`;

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

  return Object.freeze({ findActiveByEmail, findActiveById });
}
