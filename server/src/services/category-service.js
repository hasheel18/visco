import { CatalogueError, isDuplicateEntryError } from "./catalogue-errors.js";

const maxAncestorWalk = 8;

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

export function createCategoryService({ repository, withTransaction }) {
  if (!repository || typeof withTransaction !== "function") {
    throw new Error(
      "A category repository and transaction helper are required.",
    );
  }

  async function findParent(parentId, connection) {
    const parent = await repository.findForUpdate(parentId, connection);
    if (!parent) {
      conflict("PARENT_NOT_FOUND", "Parent category was not found.");
    }
    if (parent.archived_at != null) {
      conflict(
        "CATEGORY_ARCHIVED",
        "Archived categories cannot be referenced.",
      );
    }
    if (parent.parent_id !== null) {
      conflict(
        "HIERARCHY_DEPTH_EXCEEDED",
        "Categories support two levels maximum.",
      );
    }
    return parent;
  }

  async function detectCycle(startId, parentId, connection) {
    const seen = new Set([startId]);
    let currentId = parentId;
    for (let step = 0; step < maxAncestorWalk; step += 1) {
      if (seen.has(currentId)) {
        conflict(
          "CATEGORY_CYCLE",
          "Category hierarchy cannot contain a cycle.",
        );
      }
      seen.add(currentId);
      const row = await repository.findById(currentId, connection);
      if (!row || row.parent_id === null) {
        return;
      }
      currentId = Number(row.parent_id);
    }
    conflict("CATEGORY_CYCLE", "Category hierarchy cannot contain a cycle.");
  }

  async function getById(id) {
    const row = await repository.findById(id);
    if (!row) {
      conflict("NOT_FOUND", "Category was not found.");
    }
    return row;
  }

  async function list(query) {
    return repository.findMany(query);
  }

  async function create(input, { now = new Date() } = {}) {
    try {
      return await withTransaction(async (connection) => {
        if (input.parentId !== null) {
          await findParent(input.parentId, connection);
        }
        if (await repository.slugExists(input.slug, { connection })) {
          conflict("SLUG_CONFLICT", "Category slug is already in use.");
        }
        const id = await repository.insert({ ...input, now }, connection);
        return {
          id,
          parent_id: input.parentId,
          name: input.name,
          slug: input.slug,
          description: input.description,
          display_order: input.displayOrder,
          archived_at: null,
          created_at: utcString(now),
          updated_at: utcString(now),
        };
      });
    } catch (error) {
      if (isDuplicateEntryError(error)) {
        conflict("SLUG_CONFLICT", "Category slug is already in use.");
      }
      throw error;
    }
  }

  async function patch(id, input, { now = new Date() } = {}) {
    try {
      return await withTransaction(async (connection) => {
        const current = await repository.findForUpdate(id, connection);
        if (!current) {
          conflict("NOT_FOUND", "Category was not found.");
        }
        if (current.archived_at != null) {
          conflict(
            "ARCHIVED_RECORD",
            "Archived categories cannot be modified.",
          );
        }

        const nextParentId =
          input.parentId !== undefined
            ? input.parentId
            : Number(current.parent_id);

        if (input.parentId !== undefined && input.parentId !== null) {
          if (input.parentId === id) {
            conflict(
              "CATEGORY_CYCLE",
              "Category hierarchy cannot contain a cycle.",
            );
          }
          await findParent(input.parentId, connection);
          await detectCycle(id, input.parentId, connection);
          if (
            nextParentId !== Number(current.parent_id) &&
            (await repository.countActiveChildren(id, connection)) > 0
          ) {
            conflict(
              "CATEGORY_HAS_ACTIVE_CHILDREN",
              "Categories with active children cannot be moved to a child level.",
            );
          }
        }

        if (
          input.slug !== undefined &&
          input.slug !== current.slug &&
          (await repository.slugExists(input.slug, {
            exceptId: id,
            connection,
          }))
        ) {
          conflict("SLUG_CONFLICT", "Category slug is already in use.");
        }

        await repository.update({ id, ...input, now }, connection);
        return {
          ...current,
          parent_id: nextParentId,
          name: input.name ?? current.name,
          slug: input.slug ?? current.slug,
          description:
            input.description !== undefined
              ? input.description
              : (current.description ?? null),
          display_order: input.displayOrder ?? Number(current.display_order),
          archived_at: current.archived_at ?? null,
          updated_at: utcString(now),
        };
      });
    } catch (error) {
      if (isDuplicateEntryError(error)) {
        conflict("SLUG_CONFLICT", "Category slug is already in use.");
      }
      throw error;
    }
  }

  async function reorder({ parentId, orderedIds }, { now = new Date() } = {}) {
    return withTransaction(async (connection) => {
      if (parentId !== null) {
        const parent = await repository.findForUpdate(parentId, connection);
        if (!parent) {
          throw new CatalogueError(
            "PARENT_NOT_FOUND",
            "Parent category was not found.",
          );
        }
        if (parent.archived_at !== null) {
          conflict(
            "CATEGORY_ARCHIVED",
            "Archived categories cannot be referenced.",
          );
        }
        if (parent.parent_id !== null) {
          conflict(
            "HIERARCHY_DEPTH_EXCEEDED",
            "Categories support two levels maximum.",
          );
        }
      }

      const activeIds = await repository.listActiveIds(parentId, connection);
      if (orderedIds.length !== activeIds.length) {
        conflict(
          "ORDER_CONFLICT",
          "Ordered identifiers must match all active categories in this level.",
        );
      }
      const expected = new Set(activeIds);
      for (const id of orderedIds) {
        if (!expected.has(id)) {
          conflict(
            "ORDER_CONFLICT",
            "Ordered identifiers must match all active categories in this level.",
          );
        }
      }

      for (let index = 0; index < orderedIds.length; index += 1) {
        await repository.setDisplayOrder(
          { id: orderedIds[index], displayOrder: index, now },
          connection,
        );
      }
      return repository.findMany(
        { includeArchived: false, parentId },
        connection,
      );
    });
  }

  async function archive(id, { now = new Date() } = {}) {
    return withTransaction(async (connection) => {
      const current = await repository.findForUpdate(id, connection);
      if (!current) {
        conflict("NOT_FOUND", "Category was not found.");
      }
      if (current.archived_at != null) {
        conflict("ALREADY_ARCHIVED", "Category is already archived.");
      }
      if ((await repository.countActiveChildren(id, connection)) > 0) {
        conflict(
          "CATEGORY_HAS_ACTIVE_CHILDREN",
          "Archive child categories before archiving their parent.",
        );
      }
      if ((await repository.countActiveEquipment(id, connection)) > 0) {
        conflict(
          "CATEGORY_IN_USE",
          "Archive or reassign equipment before archiving this category.",
        );
      }
      if ((await repository.countActiveTemplates(id, connection)) > 0) {
        conflict(
          "CATEGORY_HAS_TEMPLATES",
          "Delete specification templates before archiving this category.",
        );
      }
      await repository.archive({ id, now }, connection);
      return {
        ...current,
        archived_at: utcString(now),
        updated_at: utcString(now),
      };
    });
  }

  return Object.freeze({
    getById,
    list,
    create,
    patch,
    reorder,
    archive,
  });
}
