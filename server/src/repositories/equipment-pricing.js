import { dbPool } from "../db/pool.js";
import { toUtcString } from "./categories.js";

const pricingColumns = `id, equipment_id, period, amount, active,
                              created_at, updated_at`;
const periodPattern = /^(hourly|daily|weekly|monthly)$/;
const amountPattern = /^\d{1,10}(?:\.\d{1,2})?$/;

export function createEquipmentPricingRepository({
  config = null,
  options = {},
} = {}) {
  const injectedConnection = options.connection ?? null;

  async function query(sql, params, connection = null) {
    const active = connection ?? injectedConnection;
    if (active) {
      const result = await active.query(sql, params);
      return Array.isArray(result) ? result[0] : result;
    }
    const [rows] = await dbPool.getPool(config).query(sql, params);
    return rows;
  }

  async function execute(sql, params, connection = null) {
    const active = connection ?? injectedConnection;
    if (active) {
      const [result] = await active.query(sql, params);
      return result;
    }
    const [result] = await dbPool.getPool(config).query(sql, params);
    return result;
  }

  function validId(id) {
    if (!Number.isSafeInteger(id) || id < 1) {
      throw new Error("Pricing identifier is invalid.");
    }
  }

  function validPeriod(period) {
    if (typeof period !== "string" || !periodPattern.test(period)) {
      throw new Error("Pricing period is invalid.");
    }
  }

  function validAmount(amount) {
    if (typeof amount !== "string" || !amountPattern.test(amount)) {
      throw new Error("Pricing amount is invalid.");
    }
  }

  async function findByEquipment(equipmentId, connection = null) {
    validId(equipmentId);
    return query(
      `SELECT ${pricingColumns}
         FROM equipment_pricing
        WHERE equipment_id = ?
        ORDER BY FIELD(period, 'hourly', 'daily', 'weekly', 'monthly'), id ASC`,
      [equipmentId],
      connection,
    );
  }

  async function findForUpdateByEquipment(equipmentId, connection) {
    validId(equipmentId);
    if (!connection) {
      throw new Error("A transaction connection is required.");
    }
    return query(
      `SELECT ${pricingColumns}
         FROM equipment_pricing
        WHERE equipment_id = ?
        ORDER BY id ASC
          FOR UPDATE`,
      [equipmentId],
      connection,
    );
  }

  async function activateOrUpdate(
    { id, equipmentId, amount, active = 1, now },
    connection = null,
  ) {
    validId(id);
    validId(equipmentId);
    validAmount(amount);
    const result = await execute(
      `UPDATE equipment_pricing
          SET amount = ?, active = ?, updated_at = ?
        WHERE id = ?
          AND equipment_id = ?`,
      [amount, active, toUtcString(now), id, equipmentId],
      connection,
    );
    return result.affectedRows === 1;
  }

  async function deactivate({ id, equipmentId, now }, connection = null) {
    validId(id);
    validId(equipmentId);
    const result = await execute(
      `UPDATE equipment_pricing
          SET active = 0, updated_at = ?
        WHERE id = ?
          AND equipment_id = ?
          AND active = 1`,
      [toUtcString(now), id, equipmentId],
      connection,
    );
    return result.affectedRows === 1;
  }

  async function deactivateAll({ equipmentId, now }, connection = null) {
    validId(equipmentId);
    const result = await execute(
      `UPDATE equipment_pricing
          SET active = 0, updated_at = ?
        WHERE equipment_id = ?
          AND active = 1`,
      [toUtcString(now), equipmentId],
      connection,
    );
    return result.affectedRows;
  }

  async function insert(
    { equipmentId, period, amount, now },
    connection = null,
  ) {
    validId(equipmentId);
    validPeriod(period);
    validAmount(amount);
    const createdAt = toUtcString(now);
    const result = await execute(
      `INSERT INTO equipment_pricing
         (equipment_id, period, amount, active, created_at, updated_at)
       VALUES (?, ?, ?, 1, ?, ?)`,
      [equipmentId, period, amount, createdAt, createdAt],
      connection,
    );
    return Number(result.insertId);
  }

  return Object.freeze({
    findByEquipment,
    findForUpdateByEquipment,
    activateOrUpdate,
    deactivate,
    deactivateAll,
    insert,
  });
}
