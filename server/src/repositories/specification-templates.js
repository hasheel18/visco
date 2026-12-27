import { dbPool } from "../db/pool.js";
import { toUtcString } from "./categories.js";

const templateColumns = `id, category_id, name, value_type, unit, required,
                               display_order, created_at, updated_at`;
const allowedTypes = new Set(["text", "number", "boolean", "date"]);
const maxNameLength = 150;
const maxUnitLength = 50;
const maxTemplateDisplayOrder = 4294967295;

export function createSpecificationTemplatesRepository({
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
      throw new Error("Specification template identifier is invalid.");
    }
  }

  function validName(name) {
    if (
      typeof name !== "string" ||
      name.length === 0 ||
      name.length > maxNameLength
    ) {
      throw new Error("Specification template name is invalid.");
    }
  }

  function validType(valueType) {
    if (typeof valueType !== "string" || !allowedTypes.has(valueType)) {
      throw new Error("Specification value type is invalid.");
    }
  }

  function validUnit(unit) {
    if (
      unit !== null &&
      (typeof unit !== "string" || unit.length > maxUnitLength)
    ) {
      throw new Error("Specification template unit is invalid.");
    }
  }

  function validDisplayOrder(displayOrder) {
    if (
      !Number.isSafeInteger(displayOrder) ||
      displayOrder < 0 ||
      displayOrder > maxTemplateDisplayOrder
    ) {
      throw new Error("Specification template display order is invalid.");
    }
  }

  async function findById(id, connection = null) {
    validId(id);
    const [row] = await query(
      `SELECT ${templateColumns}
         FROM specification_templates
        WHERE id = ?
        LIMIT 1`,
      [id],
      connection,
    );
    return row ?? null;
  }

  async function findForUpdate(id, connection) {
    validId(id);
    if (!connection) {
      throw new Error("A transaction connection is required.");
    }
    const [row] = await query(
      `SELECT ${templateColumns}
         FROM specification_templates
        WHERE id = ?
        LIMIT 1
          FOR UPDATE`,
      [id],
      connection,
    );
    return row ?? null;
  }

  async function findByCategory(categoryId, connection = null) {
    validId(categoryId);
    return query(
      `SELECT ${templateColumns}
         FROM specification_templates
        WHERE category_id = ?
        ORDER BY display_order ASC, id ASC`,
      [categoryId],
      connection,
    );
  }

  async function findForUpdateByCategory(categoryId, connection) {
    validId(categoryId);
    if (!connection) {
      throw new Error("A transaction connection is required.");
    }
    return query(
      `SELECT ${templateColumns}
         FROM specification_templates
        WHERE category_id = ?
        ORDER BY id ASC
          FOR UPDATE`,
      [categoryId],
      connection,
    );
  }

  async function nameExists(
    categoryId,
    name,
    { exceptId = null, connection = null } = {},
  ) {
    validId(categoryId);
    validName(name);
    const clauses = ["category_id = ?", "name = ?"];
    const params = [categoryId, name];
    if (exceptId !== null) {
      validId(exceptId);
      clauses.push("id <> ?");
      params.push(exceptId);
    }
    const [row] = await query(
      `SELECT 1 AS present
         FROM specification_templates
        WHERE ${clauses.join(" AND ")}
        LIMIT 1`,
      params,
      connection,
    );
    return Boolean(row);
  }

  async function maxDisplayOrder(categoryId, connection = null) {
    validId(categoryId);
    const [row] = await query(
      `SELECT COALESCE(MAX(display_order), -1) AS max_order
         FROM specification_templates
        WHERE category_id = ?`,
      [categoryId],
      connection,
    );
    return Number(row?.max_order ?? -1);
  }

  async function countByCategory(categoryId, connection = null) {
    validId(categoryId);
    const [row] = await query(
      `SELECT COUNT(*) AS total
         FROM specification_templates
        WHERE category_id = ?`,
      [categoryId],
      connection,
    );
    return Number(row?.total ?? 0);
  }

  async function countByTemplate(templateId, connection = null) {
    validId(templateId);
    const [row] = await query(
      `SELECT COUNT(*) AS total
         FROM equipment_specifications
        WHERE template_id = ?`,
      [templateId],
      connection,
    );
    return Number(row?.total ?? 0);
  }

  async function findSpecificationsForUpdateByTemplate(templateId, connection) {
    validId(templateId);
    if (!connection) {
      throw new Error("A transaction connection is required.");
    }
    return query(
      `SELECT id, equipment_id, template_id, value_type, display_order
         FROM equipment_specifications
        WHERE template_id = ?
        ORDER BY id ASC
          FOR UPDATE`,
      [templateId],
      connection,
    );
  }

  async function detachSpecificationsByTemplate(
    { templateId, name, unit, now },
    connection,
  ) {
    validId(templateId);
    validName(name);
    validUnit(unit);
    if (!connection) {
      throw new Error("A transaction connection is required.");
    }
    const result = await execute(
      `UPDATE equipment_specifications
          SET custom_name = ?, custom_unit = ?, template_id = NULL,
              updated_at = ?
        WHERE template_id = ?`,
      [name, unit, toUtcString(now), templateId],
      connection,
    );
    return result.affectedRows;
  }

  async function insert(
    {
      categoryId,
      name,
      valueType,
      unit = null,
      required = false,
      displayOrder,
      now,
    },
    connection = null,
  ) {
    validId(categoryId);
    validName(name);
    validType(valueType);
    validUnit(unit);
    validDisplayOrder(displayOrder);
    const createdAt = toUtcString(now);
    const result = await execute(
      `INSERT INTO specification_templates
         (category_id, name, value_type, unit, required, display_order,
          created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        categoryId,
        name,
        valueType,
        unit,
        required ? 1 : 0,
        displayOrder,
        createdAt,
        createdAt,
      ],
      connection,
    );
    return Number(result.insertId);
  }

  async function update(
    { id, categoryId, name, valueType, unit, required, displayOrder, now },
    connection = null,
  ) {
    validId(id);
    validId(categoryId);
    const assignments = [];
    const params = [];
    if (name !== undefined) {
      validName(name);
      assignments.push("name = ?");
      params.push(name);
    }
    if (valueType !== undefined) {
      validType(valueType);
      assignments.push("value_type = ?");
      params.push(valueType);
    }
    if (unit !== undefined) {
      validUnit(unit);
      assignments.push("unit = ?");
      params.push(unit);
    }
    if (required !== undefined) {
      assignments.push("required = ?");
      params.push(required ? 1 : 0);
    }
    if (displayOrder !== undefined) {
      validDisplayOrder(displayOrder);
      assignments.push("display_order = ?");
      params.push(displayOrder);
    }
    assignments.push("updated_at = ?");
    params.push(toUtcString(now));
    params.push(id, categoryId);

    const result = await execute(
      `UPDATE specification_templates
          SET ${assignments.join(", ")}
        WHERE id = ?
          AND category_id = ?`,
      params,
      connection,
    );
    return result.affectedRows === 1;
  }

  async function setDisplayOrder(
    { id, categoryId, displayOrder, now },
    connection = null,
  ) {
    validId(id);
    validId(categoryId);
    validDisplayOrder(displayOrder);
    const result = await execute(
      `UPDATE specification_templates
          SET display_order = ?, updated_at = ?
        WHERE id = ?
          AND category_id = ?`,
      [displayOrder, toUtcString(now), id, categoryId],
      connection,
    );
    return result.affectedRows === 1;
  }

  async function remove({ id, categoryId }, connection = null) {
    validId(id);
    validId(categoryId);
    const result = await execute(
      `DELETE FROM specification_templates
        WHERE id = ?
          AND category_id = ?`,
      [id, categoryId],
      connection,
    );
    return result.affectedRows === 1;
  }

  return Object.freeze({
    findById,
    findForUpdate,
    findByCategory,
    findForUpdateByCategory,
    nameExists,
    maxDisplayOrder,
    countByCategory,
    countByTemplate,
    findSpecificationsForUpdateByTemplate,
    detachSpecificationsByTemplate,
    insert,
    update,
    setDisplayOrder,
    remove,
  });
}
