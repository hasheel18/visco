import { dbPool } from "../db/pool.js";
import {
  canonicalizeSpecificationNumber,
  validateSpecificationDate,
} from "../validators/equipment-specifications.js";
import { hasControlCharacter } from "../validators/catalogue.js";
import { toUtcString } from "./categories.js";

const specificationColumns = `id, equipment_id, template_id, value_type,
                                     value_text, value_number, value_boolean,
                                     DATE_FORMAT(value_date, '%Y-%m-%d') AS value_date,
                                     custom_name, custom_unit, display_order,
                                     created_at, updated_at`;
const allowedTypes = new Set(["text", "number", "boolean", "date"]);
const maxNameLength = 150;
const maxUnitLength = 50;
const maxTextLength = 1000;
const maxDisplayOrder = 4294967295;

export function createEquipmentSpecificationsRepository({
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
      throw new Error("Equipment specification identifier is invalid.");
    }
  }

  function validName(name) {
    if (
      typeof name !== "string" ||
      name.length === 0 ||
      name.length > maxNameLength ||
      hasControlCharacter(name)
    ) {
      throw new Error("Custom specification name is invalid.");
    }
  }

  function validUnit(unit) {
    if (
      unit !== null &&
      (typeof unit !== "string" ||
        unit.length === 0 ||
        unit.length > maxUnitLength ||
        hasControlCharacter(unit))
    ) {
      throw new Error("Custom specification unit is invalid.");
    }
  }

  function validDisplayOrder(displayOrder) {
    if (
      !Number.isSafeInteger(displayOrder) ||
      displayOrder < 0 ||
      displayOrder > maxDisplayOrder
    ) {
      throw new Error("Specification display order is invalid.");
    }
  }

  function typedColumns(valueType, value) {
    if (typeof valueType !== "string" || !allowedTypes.has(valueType)) {
      throw new Error("Specification value type is invalid.");
    }
    const columns = {
      value_text: null,
      value_number: null,
      value_boolean: null,
      value_date: null,
    };
    if (valueType === "text") {
      if (
        typeof value !== "string" ||
        value.length === 0 ||
        value.length > maxTextLength ||
        hasControlCharacter(value, true)
      ) {
        throw new Error("Specification text value is invalid.");
      }
      columns.value_text = value;
    } else if (valueType === "number") {
      columns.value_number = canonicalizeSpecificationNumber(value);
    } else if (valueType === "boolean") {
      if (typeof value !== "boolean") {
        throw new Error("Specification boolean value is invalid.");
      }
      columns.value_boolean = value ? 1 : 0;
    } else {
      columns.value_date = validateSpecificationDate(value);
    }
    return columns;
  }

  async function findByEquipment(equipmentId, connection = null) {
    validId(equipmentId);
    return query(
      `SELECT ${specificationColumns}
          FROM equipment_specifications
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
      `SELECT ${specificationColumns}
          FROM equipment_specifications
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
          FROM equipment_specifications
         WHERE equipment_id = ?`,
      [equipmentId],
      connection,
    );
    return Number(row?.total ?? 0);
  }

  async function customNameExists(
    { equipmentId, name, exceptId = null },
    connection = null,
  ) {
    validId(equipmentId);
    validName(name);
    const clauses = [
      "equipment_id = ?",
      "template_id IS NULL",
      "LOWER(custom_name) = LOWER(?)",
    ];
    const params = [equipmentId, name];
    if (exceptId !== null) {
      validId(exceptId);
      clauses.push("id <> ?");
      params.push(exceptId);
    }
    const [row] = await query(
      `SELECT 1 AS present
          FROM equipment_specifications
         WHERE ${clauses.join(" AND ")}
         LIMIT 1`,
      params,
      connection,
    );
    return Boolean(row);
  }

  async function insert(
    {
      equipmentId,
      templateId = null,
      valueType,
      value,
      customName = null,
      customUnit = null,
      displayOrder,
      now,
    },
    connection = null,
  ) {
    validId(equipmentId);
    if (templateId !== null) {
      validId(templateId);
    }
    validDisplayOrder(displayOrder);
    if (customName !== null) {
      validName(customName);
      validUnit(customUnit);
    }
    const typed = typedColumns(valueType, value);
    const createdAt = toUtcString(now);
    const result = await execute(
      `INSERT INTO equipment_specifications
          (equipment_id, template_id, value_type, value_text, value_number,
           value_boolean, value_date, custom_name, custom_unit,
           display_order, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        equipmentId,
        templateId,
        valueType,
        typed.value_text,
        typed.value_number,
        typed.value_boolean,
        typed.value_date,
        customName,
        customUnit,
        displayOrder,
        createdAt,
        createdAt,
      ],
      connection,
    );
    return Number(result.insertId);
  }

  async function update(
    {
      id,
      equipmentId,
      valueType,
      value,
      customName,
      customUnit,
      displayOrder,
      now,
    },
    connection = null,
  ) {
    validId(id);
    validId(equipmentId);
    validDisplayOrder(displayOrder);
    const typed = typedColumns(valueType, value);
    const assignments = [
      "value_type = ?",
      "value_text = ?",
      "value_number = ?",
      "value_boolean = ?",
      "value_date = ?",
      "display_order = ?",
      "updated_at = ?",
    ];
    const params = [
      valueType,
      typed.value_text,
      typed.value_number,
      typed.value_boolean,
      typed.value_date,
      displayOrder,
      toUtcString(now),
    ];
    if (customName !== undefined) {
      validName(customName);
      const unit = customUnit ?? null;
      validUnit(unit);
      assignments.push("custom_name = ?", "custom_unit = ?");
      params.push(customName, unit);
    }
    params.push(id, equipmentId);
    const result = await execute(
      `UPDATE equipment_specifications
          SET ${assignments.join(", ")}
         WHERE id = ?
           AND equipment_id = ?`,
      params,
      connection,
    );
    return result.affectedRows === 1;
  }

  async function detach(
    { id, equipmentId, templateId, name, unit, now },
    connection,
  ) {
    validId(id);
    validId(equipmentId);
    validId(templateId);
    validName(name);
    const safeUnit = unit ?? null;
    validUnit(safeUnit);
    if (!connection) {
      throw new Error("A transaction connection is required.");
    }
    const result = await execute(
      `UPDATE equipment_specifications
          SET custom_name = ?, custom_unit = ?, template_id = NULL,
              updated_at = ?
         WHERE id = ?
           AND equipment_id = ?
           AND template_id = ?`,
      [name, safeUnit, toUtcString(now), id, equipmentId, templateId],
      connection,
    );
    return result.affectedRows === 1;
  }

  async function remove({ id, equipmentId }, connection = null) {
    validId(id);
    validId(equipmentId);
    const result = await execute(
      `DELETE FROM equipment_specifications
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
    customNameExists,
    insert,
    update,
    detach,
    remove,
  });
}
