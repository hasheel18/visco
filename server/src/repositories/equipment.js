import { dbPool } from "../db/pool.js";
import { toUtcString } from "./categories.js";

const equipmentColumns = `id, category_id, name, slug, description,
                                 tracking_mode, pricing_mode, featured_order,
                                 archived_at, created_at, updated_at`;

export function createEquipmentRepository({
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
      throw new Error("Equipment identifier is invalid.");
    }
  }

  function validSlug(slug) {
    if (typeof slug !== "string" || slug.length === 0 || slug.length > 200) {
      throw new Error("Equipment slug is invalid.");
    }
  }

  function buildFilters({
    includeArchived = false,
    categoryId = null,
    q = null,
  }) {
    const clauses = [];
    const params = [];
    if (!includeArchived) {
      clauses.push("archived_at IS NULL");
    }
    if (categoryId !== null) {
      validId(categoryId);
      clauses.push("category_id = ?");
      params.push(categoryId);
    }
    if (q !== null) {
      const escaped = q.replace(/[\\%_]/g, "\\$&");
      const pattern = `%${escaped}%`;
      clauses.push(
        `(name LIKE ? ESCAPE '\\\\' OR slug LIKE ? ESCAPE '\\\\' OR description LIKE ? ESCAPE '\\\\')`,
      );
      params.push(pattern, pattern, pattern);
    }
    return {
      where: clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "",
      params,
    };
  }

  async function findById(id, connection = null) {
    validId(id);
    const [row] = await query(
      `SELECT ${equipmentColumns}
         FROM equipment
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
      `SELECT ${equipmentColumns}
         FROM equipment
        WHERE id = ?
        LIMIT 1
          FOR UPDATE`,
      [id],
      connection,
    );
    return row ?? null;
  }

  async function findPublicBySlug(slug, connection = null) {
    validSlug(slug);
    const [row] = await query(
      `SELECT ${equipmentColumns}
         FROM equipment
        WHERE slug = ?
          AND archived_at IS NULL
        LIMIT 1`,
      [slug],
      connection,
    );
    return row ?? null;
  }

  async function findFeatured(connection = null) {
    return query(
      `SELECT ${equipmentColumns}
          FROM equipment
         WHERE archived_at IS NULL
           AND featured_order IS NOT NULL
         ORDER BY featured_order ASC, id ASC`,
      [],
      connection,
    );
  }

  async function findActiveForUpdate(connection) {
    if (!connection) {
      throw new Error("A transaction connection is required.");
    }
    return query(
      `SELECT ${equipmentColumns}
          FROM equipment
         WHERE archived_at IS NULL
         ORDER BY id ASC
           FOR UPDATE`,
      [],
      connection,
    );
  }

  async function updateFeaturedOrder(
    { id, featuredOrder, now },
    connection = null,
  ) {
    validId(id);
    if (
      featuredOrder !== null &&
      (!Number.isSafeInteger(featuredOrder) ||
        featuredOrder < 0 ||
        featuredOrder > 4294967295)
    ) {
      throw new Error("Equipment featured order is invalid.");
    }
    const result = await execute(
      `UPDATE equipment
          SET featured_order = ?, updated_at = ?
        WHERE id = ?
          AND archived_at IS NULL`,
      [featuredOrder, toUtcString(now), id],
      connection,
    );
    return result.affectedRows === 1;
  }

  async function findMany(filters = {}, connection = null) {
    const { where, params } = buildFilters(filters);
    return query(
      `SELECT ${equipmentColumns}
         FROM equipment
        ${where}
        ORDER BY created_at DESC, id DESC`,
      params,
      connection,
    );
  }

  async function findPage(filters = {}, connection = null) {
    const { where, params } = buildFilters(filters);
    const [countRow] = await query(
      `SELECT COUNT(*) AS total
         FROM equipment
        ${where}`,
      params,
      connection,
    );
    const rows = await query(
      `SELECT ${equipmentColumns}
         FROM equipment
        ${where}
        ORDER BY created_at DESC, id DESC
        LIMIT ? OFFSET ?`,
      [...params, filters.pageSize, (filters.page - 1) * filters.pageSize],
      connection,
    );
    return { items: rows, total: Number(countRow?.total ?? 0) };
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
         FROM equipment
        WHERE ${clauses.join(" AND ")}
        LIMIT 1`,
      params,
      connection,
    );
    return Boolean(row);
  }

  async function insert(
    {
      categoryId,
      name,
      slug,
      description = null,
      trackingMode,
      pricingMode,
      now,
    },
    connection = null,
  ) {
    validId(categoryId);
    validSlug(slug);
    const createdAt = toUtcString(now);
    const result = await execute(
      `INSERT INTO equipment
         (category_id, name, slug, description, tracking_mode,
          pricing_mode, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        categoryId,
        name,
        slug,
        description,
        trackingMode,
        pricingMode,
        createdAt,
        createdAt,
      ],
      connection,
    );
    return Number(result.insertId);
  }

  async function update(
    { id, categoryId, name, slug, description, trackingMode, pricingMode, now },
    connection = null,
  ) {
    validId(id);
    const assignments = [];
    const params = [];
    if (categoryId !== undefined) {
      validId(categoryId);
      assignments.push("category_id = ?");
      params.push(categoryId);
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
    if (trackingMode !== undefined) {
      assignments.push("tracking_mode = ?");
      params.push(trackingMode);
    }
    if (pricingMode !== undefined) {
      assignments.push("pricing_mode = ?");
      params.push(pricingMode);
    }
    assignments.push("updated_at = ?");
    params.push(toUtcString(now));
    params.push(id);

    await execute(
      `UPDATE equipment
          SET ${assignments.join(", ")}
        WHERE id = ?
          AND archived_at IS NULL`,
      params,
      connection,
    );
  }

  async function archive({ id, now }, connection = null) {
    validId(id);
    const at = toUtcString(now);
    const result = await execute(
      `UPDATE equipment
          SET archived_at = ?, featured_order = NULL, updated_at = ?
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
    findFeatured,
    findActiveForUpdate,
    updateFeaturedOrder,
    findPublicBySlug,
    findMany,
    findPage,
    slugExists,
    insert,
    update,
    archive,
  });
}
