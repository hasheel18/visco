import { dbPool } from "../db/pool.js";

const categoryColumns = `id, parent_id, name, slug, description,
                                display_order, archived_at, created_at, updated_at`;

export function toUtcString(value) {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new Error("Timestamp is invalid.");
  }
  return date.toISOString().replace("T", " ").replace("Z", "");
}

export function createCategoriesRepository({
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
      throw new Error("Category identifier is invalid.");
    }
  }

  function validSlug(slug) {
    if (typeof slug !== "string" || slug.length === 0 || slug.length > 150) {
      throw new Error("Category slug is invalid.");
    }
  }

  async function findById(id, connection = null) {
    validId(id);
    const [row] = await query(
      `SELECT ${categoryColumns}
         FROM categories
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
      `SELECT ${categoryColumns}
         FROM categories
        WHERE id = ?
        LIMIT 1
          FOR UPDATE`,
      [id],
      connection,
    );
    return row ?? null;
  }

  async function findMany(
    { includeArchived = false, parentId = undefined } = {},
    connection = null,
  ) {
    const clauses = [];
    const params = [];
    if (!includeArchived) {
      clauses.push("archived_at IS NULL");
    }
    if (parentId === null) {
      clauses.push("parent_id IS NULL");
    } else if (parentId !== undefined) {
      validId(parentId);
      clauses.push("parent_id = ?");
      params.push(parentId);
    }
    return query(
      `SELECT ${categoryColumns}
         FROM categories
        WHERE ${clauses.join(" AND ")}
        ORDER BY display_order ASC, id ASC`,
      params,
      connection,
    );
  }

  async function listActiveIds(parentId = null, connection = null) {
    const rows = await findMany(
      { includeArchived: false, parentId },
      connection,
    );
    return rows.map((row) => Number(row.id));
  }

  async function slugExists(slug, { exceptId = null, connection = null } = {}) {
    validSlug(slug);
    const clauses = ["slug = ?"];
    const params = [slug];
    if (exceptId !== null) {
      validId(exceptId);
      clauses.push("id <> ?");
      params.push(exceptId);
    }
    const [row] = await query(
      `SELECT 1 AS present
         FROM categories
        WHERE ${clauses.join(" AND ")}
        LIMIT 1`,
      params,
      connection,
    );
    return Boolean(row);
  }

  async function countActiveChildren(parentId, connection = null) {
    validId(parentId);
    const [row] = await query(
      `SELECT COUNT(*) AS total
         FROM categories
        WHERE parent_id = ?
          AND archived_at IS NULL`,
      [parentId],
      connection,
    );
    return Number(row?.total ?? 0);
  }

  async function countActiveEquipment(categoryId, connection = null) {
    validId(categoryId);
    const [row] = await query(
      `SELECT COUNT(*) AS total
         FROM equipment
        WHERE category_id = ?
          AND archived_at IS NULL`,
      [categoryId],
      connection,
    );
    return Number(row?.total ?? 0);
  }

  async function countActiveTemplates(categoryId, connection = null) {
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

  async function insert(
    { parentId = null, name, slug, description = null, displayOrder = 0, now },
    connection = null,
  ) {
    if (parentId !== null) {
      validId(parentId);
    }
    validSlug(slug);
    const createdAt = toUtcString(now);
    const result = await execute(
      `INSERT INTO categories
         (parent_id, name, slug, description, display_order,
          created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [parentId, name, slug, description, displayOrder, createdAt, createdAt],
      connection,
    );
    return Number(result.insertId);
  }

  async function update(
    { id, parentId, name, slug, description, displayOrder, now },
    connection = null,
  ) {
    validId(id);
    const assignments = [];
    const params = [];
    if (parentId !== undefined) {
      if (parentId !== null) {
        validId(parentId);
      }
      assignments.push("parent_id = ?");
      params.push(parentId);
    }
    if (name !== undefined) {
      assignments.push("name = ?");
      params.push(name);
    }
    if (slug !== undefined) {
      validSlug(slug);
      assignments.push("slug = ?");
      params.push(slug);
    }
    if (description !== undefined) {
      assignments.push("description = ?");
      params.push(description);
    }
    if (displayOrder !== undefined) {
      assignments.push("display_order = ?");
      params.push(displayOrder);
    }
    assignments.push("updated_at = ?");
    params.push(toUtcString(now));
    params.push(id);

    await execute(
      `UPDATE categories
          SET ${assignments.join(", ")}
        WHERE id = ?
          AND archived_at IS NULL`,
      params,
      connection,
    );
  }

  async function setDisplayOrder({ id, displayOrder, now }, connection = null) {
    validId(id);
    await execute(
      `UPDATE categories
          SET display_order = ?, updated_at = ?
        WHERE id = ?
          AND archived_at IS NULL`,
      [displayOrder, toUtcString(now), id],
      connection,
    );
  }

  async function archive({ id, now }, connection = null) {
    validId(id);
    const at = toUtcString(now);
    const result = await execute(
      `UPDATE categories
          SET archived_at = ?, updated_at = ?
        WHERE id = ?
          AND archived_at IS NULL`,
      [at, at, id],
      connection,
    );
    return result.affectedRows === 1;
  }

  return Object.freeze({
    findById,
    findForUpdate,
    findMany,
    listActiveIds,
    slugExists,
    countActiveChildren,
    countActiveEquipment,
    countActiveTemplates,
    insert,
    update,
    setDisplayOrder,
    archive,
  });
}
