import { dbPool } from "../db/pool.js";
import { toUtcString } from "./categories.js";

const imageColumns = `id, equipment_id, public_url, provider_public_id,
                             display_order, created_at, updated_at`;
const maxDisplayOrder = 4294967295;

export function createEquipmentImagesRepository({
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
      throw new Error("Equipment image identifier is invalid.");
    }
  }

  function validUrl(value) {
    if (typeof value !== "string" || value.length === 0 || value.length > 500) {
      throw new Error("Image public URL is invalid.");
    }
  }

  function validProviderId(value) {
    if (typeof value !== "string" || value.length === 0 || value.length > 255) {
      throw new Error("Image provider identifier is invalid.");
    }
  }

  function validDisplayOrder(value) {
    if (!Number.isSafeInteger(value) || value < 0 || value > maxDisplayOrder) {
      throw new Error("Image display order is invalid.");
    }
  }

  async function findByEquipment(equipmentId, connection = null) {
    validId(equipmentId);
    return query(
      `SELECT ${imageColumns}
          FROM equipment_images
         WHERE equipment_id = ?
         ORDER BY display_order ASC, id ASC`,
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
      `SELECT ${imageColumns}
          FROM equipment_images
         WHERE equipment_id = ?
         ORDER BY id ASC
           FOR UPDATE`,
      [equipmentId],
      connection,
    );
  }

  async function countByEquipment(equipmentId, connection = null) {
    validId(equipmentId);
    const [row] = await query(
      `SELECT COUNT(*) AS total
          FROM equipment_images
         WHERE equipment_id = ?`,
      [equipmentId],
      connection,
    );
    return Number(row?.total ?? 0);
  }

  async function insert(
    { equipmentId, publicUrl, providerPublicId, displayOrder, now },
    connection = null,
  ) {
    validId(equipmentId);
    validUrl(publicUrl);
    validProviderId(providerPublicId);
    validDisplayOrder(displayOrder);
    const at = toUtcString(now);
    const result = await execute(
      `INSERT INTO equipment_images
          (equipment_id, public_url, provider_public_id, display_order,
           created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?)`,
      [equipmentId, publicUrl, providerPublicId, displayOrder, at, at],
      connection,
    );
    return Number(result.insertId);
  }

  async function updateOrders({ equipmentId, orders, now }, connection = null) {
    validId(equipmentId);
    const at = toUtcString(now);
    for (const { id, displayOrder } of orders) {
      validId(id);
      validDisplayOrder(displayOrder);
      const result = await execute(
        `UPDATE equipment_images
            SET display_order = ?, updated_at = ?
          WHERE id = ?
            AND equipment_id = ?`,
        [displayOrder, at, id, equipmentId],
        connection,
      );
      if (result.affectedRows !== 1) {
        return false;
      }
    }
    return true;
  }

  async function remove({ id, equipmentId }, connection = null) {
    validId(id);
    validId(equipmentId);
    const result = await execute(
      `DELETE FROM equipment_images
         WHERE id = ?
           AND equipment_id = ?`,
      [id, equipmentId],
      connection,
    );
    return result.affectedRows === 1;
  }

  return Object.freeze({
    findByEquipment,
    findForUpdateByEquipment,
    countByEquipment,
    insert,
    updateOrders,
    remove,
  });
}
