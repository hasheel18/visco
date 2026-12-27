import { CatalogueError, isDuplicateEntryError } from "./catalogue-errors.js";

const maxDisplayOrder = 4294967295;

function utcString(now) {
  const date = now instanceof Date ? now : new Date(now);
  if (Number.isNaN(date.getTime())) {
    throw new Error("Timestamp is invalid.");
  }
  return date.toISOString().replace("T", " ").replace("Z", "");
}

function conflict(code, message) {
  throw new CatalogueError(code, message);
}

function toTemplateRow(row) {
  return Object.freeze({
    id: Number(row.id),
    category_id: Number(row.category_id),
    name: row.name,
    value_type: row.value_type,
    unit: row.unit ?? null,
    required: Number(row.required) === 1,
    display_order: Number(row.display_order),
    created_at: row.created_at,
    updated_at: row.updated_at,
  });
}

export function createSpecificationTemplateService({
  categoriesRepository,
  templatesRepository,
  withTransaction,
}) {
  if (
    !categoriesRepository ||
    !templatesRepository ||
    typeof withTransaction !== "function"
  ) {
    throw new Error(
      "Category and specification template repositories and a transaction helper are required.",
    );
  }

  async function requireActiveCategory(categoryId, connection) {
    const category = await categoriesRepository.findForUpdate(
      categoryId,
      connection,
    );
    if (!category) {
      conflict("CATEGORY_NOT_FOUND", "Category was not found.");
    }
    if (category.archived_at != null) {
      conflict(
        "CATEGORY_ARCHIVED",
        "Archived categories cannot be referenced.",
      );
    }
    return category;
  }

  async function getByCategory(categoryId) {
    const category = await categoriesRepository.findById(categoryId);
    if (!category) {
      conflict("CATEGORY_NOT_FOUND", "Category was not found.");
    }
    return templatesRepository.findByCategory(categoryId);
  }

  async function getById(id) {
    const row = await templatesRepository.findById(id);
    if (!row) {
      conflict("NOT_FOUND", "Specification template was not found.");
    }
    return row;
  }

  async function create(categoryId, input, { now = new Date() } = {}) {
    try {
      return await withTransaction(async (connection) => {
        await requireActiveCategory(categoryId, connection);
        if (
          await templatesRepository.nameExists(categoryId, input.name, {
            connection,
          })
        ) {
          conflict(
            "TEMPLATE_NAME_CONFLICT",
            "Specification template name is already in use in this category.",
          );
        }
        const displayOrder =
          input.displayOrder !== undefined
            ? input.displayOrder
            : (await templatesRepository.maxDisplayOrder(
                categoryId,
                connection,
              )) + 1;
        if (displayOrder > maxDisplayOrder) {
          conflict(
            "ORDER_CONFLICT",
            "Specification template display order is exhausted.",
          );
        }
        const id = await templatesRepository.insert(
          { categoryId, ...input, displayOrder, now },
          connection,
        );
        return Object.freeze({
          id,
          category_id: categoryId,
          name: input.name,
          value_type: input.valueType,
          unit: input.unit,
          required: input.required,
          display_order: displayOrder,
          created_at: utcString(now),
          updated_at: utcString(now),
        });
      });
    } catch (error) {
      if (isDuplicateEntryError(error)) {
        conflict(
          "TEMPLATE_NAME_CONFLICT",
          "Specification template name is already in use in this category.",
        );
      }
      throw error;
    }
  }

  async function patch(id, input, { now = new Date() } = {}) {
    try {
      return await withTransaction(async (connection) => {
        const pre = await templatesRepository.findById(id);
        if (!pre) {
          conflict("NOT_FOUND", "Specification template was not found.");
        }
        const categoryId = Number(pre.category_id);
        await requireActiveCategory(categoryId, connection);
        const current = await templatesRepository.findForUpdate(id, connection);
        if (!current) {
          conflict("NOT_FOUND", "Specification template was not found.");
        }
        if (
          input.name !== undefined &&
          input.name !== current.name &&
          (await templatesRepository.nameExists(categoryId, input.name, {
            exceptId: id,
            connection,
          }))
        ) {
          conflict(
            "TEMPLATE_NAME_CONFLICT",
            "Specification template name is already in use in this category.",
          );
        }
        if (
          input.valueType !== undefined &&
          input.valueType !== current.value_type &&
          (await templatesRepository.countByTemplate(id, connection)) > 0
        ) {
          conflict(
            "TEMPLATE_HAS_VALUES",
            "Templates with linked specifications cannot change value type.",
          );
        }
        const updated = await templatesRepository.update(
          { id, categoryId, ...input, now },
          connection,
        );
        if (!updated) {
          conflict(
            "TEMPLATE_CONFLICT",
            "Specification template conflict occurred.",
          );
        }
        return Object.freeze({
          ...toTemplateRow(current),
          name: input.name ?? current.name,
          value_type: input.valueType ?? current.value_type,
          unit: input.unit !== undefined ? input.unit : (current.unit ?? null),
          required:
            input.required !== undefined
              ? input.required
              : Number(current.required) === 1,
          display_order: input.displayOrder ?? Number(current.display_order),
          updated_at: utcString(now),
        });
      });
    } catch (error) {
      if (isDuplicateEntryError(error)) {
        conflict(
          "TEMPLATE_NAME_CONFLICT",
          "Specification template name is already in use in this category.",
        );
      }
      throw error;
    }
  }

  async function reorder(categoryId, orderedIds, { now = new Date() } = {}) {
    return withTransaction(async (connection) => {
      await requireActiveCategory(categoryId, connection);
      const existing = await templatesRepository.findForUpdateByCategory(
        categoryId,
        connection,
      );
      if (orderedIds.length !== existing.length) {
        conflict(
          "ORDER_CONFLICT",
          "Ordered identifiers must match all templates in this category.",
        );
      }
      const positions = new Map(orderedIds.map((id, index) => [id, index]));
      for (const row of existing) {
        if (!positions.has(Number(row.id))) {
          conflict(
            "ORDER_CONFLICT",
            "Ordered identifiers must match all templates in this category.",
          );
        }
      }
      for (const row of existing) {
        const updated = await templatesRepository.setDisplayOrder(
          {
            id: Number(row.id),
            categoryId,
            displayOrder: positions.get(Number(row.id)),
            now,
          },
          connection,
        );
        if (!updated) {
          conflict(
            "TEMPLATE_CONFLICT",
            "Specification template conflict occurred.",
          );
        }
      }
      return templatesRepository.findByCategory(categoryId, connection);
    });
  }

  async function remove(id, { now = new Date() } = {}) {
    return withTransaction(async (connection) => {
      const pre = await templatesRepository.findById(id);
      if (!pre) {
        conflict("NOT_FOUND", "Specification template was not found.");
      }
      const categoryId = Number(pre.category_id);
      await requireActiveCategory(categoryId, connection);
      const current = await templatesRepository.findForUpdate(id, connection);
      if (!current) {
        conflict("NOT_FOUND", "Specification template was not found.");
      }
      const linked =
        await templatesRepository.findSpecificationsForUpdateByTemplate(
          id,
          connection,
        );
      const detached = await templatesRepository.detachSpecificationsByTemplate(
        { templateId: id, name: current.name, unit: current.unit ?? null, now },
        connection,
      );
      if (detached !== linked.length) {
        conflict(
          "TEMPLATE_CONFLICT",
          "Specification template detachment conflict occurred.",
        );
      }
      const deleted = await templatesRepository.remove(
        { id, categoryId },
        connection,
      );
      if (!deleted) {
        conflict(
          "TEMPLATE_CONFLICT",
          "Specification template conflict occurred.",
        );
      }
      return Object.freeze({ detached, template: toTemplateRow(current) });
    });
  }

  return Object.freeze({
    getByCategory,
    getById,
    create,
    patch,
    reorder,
    remove,
  });
}
