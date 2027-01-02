import { validateRatesArray } from "../validators/equipment-pricing.js";
import { CatalogueError, isDuplicateEntryError } from "./catalogue-errors.js";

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

export function createEquipmentService({
  equipmentRepository,
  categoriesRepository,
  pricingRepository,
  specificationsRepository,
  withTransaction,
}) {
  if (
    !equipmentRepository ||
    !categoriesRepository ||
    !pricingRepository ||
    !specificationsRepository ||
    typeof withTransaction !== "function"
  ) {
    throw new Error(
      "Equipment, category, pricing and specification repositories and a transaction helper are required.",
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

  async function getById(id) {
    const row = await equipmentRepository.findById(id);
    if (!row) {
      conflict("NOT_FOUND", "Equipment was not found.");
    }
    return row;
  }

  async function list(query) {
    return equipmentRepository.findPage(query);
  }

  async function getFeatured() {
    return equipmentRepository.findFeatured();
  }

  async function reorderFeatured(orderedIds, { now = new Date() } = {}) {
    return withTransaction(async (connection) => {
      const active = await equipmentRepository.findActiveForUpdate(connection);
      const activeIds = new Set(active.map((row) => Number(row.id)));
      if (
        orderedIds.length !== activeIds.size ||
        orderedIds.some((id) => !activeIds.has(id))
      ) {
        conflict(
          "ORDER_CONFLICT",
          "Ordered equipment identifiers do not match active equipment.",
        );
      }
      const positions = new Map(orderedIds.map((id, index) => [id, index]));
      for (const row of active) {
        const id = Number(row.id);
        const featuredOrder = positions.has(id) ? positions.get(id) : null;
        const current =
          row.featured_order === null || row.featured_order === undefined
            ? null
            : Number(row.featured_order);
        if (featuredOrder === current) {
          continue;
        }
        const updated = await equipmentRepository.updateFeaturedOrder(
          { id, featuredOrder, now },
          connection,
        );
        if (!updated) {
          conflict("ORDER_CONFLICT", "Equipment ordering conflict occurred.");
        }
      }
      return equipmentRepository.findFeatured(connection);
    });
  }

  async function create(input, { now = new Date() } = {}) {
    if (input.pricingMode === "inquiry_only" && input.rates != null) {
      conflict(
        "VALIDATION_ERROR",
        "Inquiry-only equipment cannot include pricing rates.",
      );
    }
    const rates =
      input.pricingMode === "rates" ? validateRatesArray(input.rates) : [];
    try {
      return await withTransaction(async (connection) => {
        await requireActiveCategory(input.categoryId, connection);
        if (await equipmentRepository.slugExists(input.slug, { connection })) {
          conflict("SLUG_CONFLICT", "Equipment slug is already in use.");
        }
        const id = await equipmentRepository.insert(
          {
            categoryId: input.categoryId,
            name: input.name,
            slug: input.slug,
            description: input.description,
            trackingMode: input.trackingMode,
            pricingMode: input.pricingMode,
            now,
          },
          connection,
        );
        const locked = await equipmentRepository.findForUpdate(id, connection);
        if (!locked) {
          conflict("NOT_FOUND", "Equipment was not found.");
        }
        for (const rate of rates) {
          await pricingRepository.insert(
            { equipmentId: id, period: rate.period, amount: rate.amount, now },
            connection,
          );
        }
        return {
          id,
          category_id: input.categoryId,
          name: input.name,
          slug: input.slug,
          description: input.description,
          tracking_mode: input.trackingMode,
          pricing_mode: input.pricingMode,
          featured_order: null,
          archived_at: null,
          created_at: utcString(now),
          updated_at: utcString(now),
        };
      });
    } catch (error) {
      if (isDuplicateEntryError(error)) {
        conflict("SLUG_CONFLICT", "Equipment slug is already in use.");
      }
      throw error;
    }
  }

  async function patch(id, input, { now = new Date() } = {}) {
    try {
      return await withTransaction(async (connection) => {
        const current = await equipmentRepository.findForUpdate(id, connection);
        if (!current) {
          conflict("NOT_FOUND", "Equipment was not found.");
        }
        if (current.archived_at != null) {
          conflict("ARCHIVED_RECORD", "Archived equipment cannot be modified.");
        }
        const nextPricingMode = input.pricingMode ?? current.pricing_mode;
        if (nextPricingMode === "rates" && current.pricing_mode !== "rates") {
          conflict(
            "PRICING_TRANSITION_INVALID",
            "Equipment cannot transition to rates mode through PATCH.",
          );
        }
        if (
          input.categoryId !== undefined &&
          Number(input.categoryId) !== Number(current.category_id) &&
          (await specificationsRepository.countByEquipment(id, connection)) > 0
        ) {
          conflict(
            "CATEGORY_CHANGE_WITH_SPECIFICATIONS",
            "Equipment with specifications cannot change category.",
          );
        }
        if (input.categoryId !== undefined) {
          await requireActiveCategory(input.categoryId, connection);
        }
        if (
          input.slug !== undefined &&
          input.slug !== current.slug &&
          (await equipmentRepository.slugExists(input.slug, {
            exceptId: id,
            connection,
          }))
        ) {
          conflict("SLUG_CONFLICT", "Equipment slug is already in use.");
        }
        await equipmentRepository.update({ id, ...input, now }, connection);
        if (
          input.pricingMode === "inquiry_only" &&
          current.pricing_mode === "rates"
        ) {
          await pricingRepository.findForUpdateByEquipment(id, connection);
          await pricingRepository.deactivateAll(
            { equipmentId: id, now },
            connection,
          );
        }
        return {
          ...current,
          category_id: input.categoryId ?? Number(current.category_id),
          name: input.name ?? current.name,
          slug: input.slug ?? current.slug,
          description:
            input.description !== undefined
              ? input.description
              : (current.description ?? null),
          tracking_mode: input.trackingMode ?? current.tracking_mode,
          pricing_mode: input.pricingMode ?? current.pricing_mode,
          archived_at: current.archived_at ?? null,
          updated_at: utcString(now),
        };
      });
    } catch (error) {
      if (isDuplicateEntryError(error)) {
        conflict("SLUG_CONFLICT", "Equipment slug is already in use.");
      }
      throw error;
    }
  }

  async function archive(id, { now = new Date() } = {}) {
    return withTransaction(async (connection) => {
      const current = await equipmentRepository.findForUpdate(id, connection);
      if (!current) {
        conflict("NOT_FOUND", "Equipment was not found.");
      }
      if (current.archived_at != null) {
        conflict("ALREADY_ARCHIVED", "Equipment is already archived.");
      }
      await equipmentRepository.archive({ id, now }, connection);
      return {
        ...current,
        featured_order: null,
        archived_at: utcString(now),
        updated_at: utcString(now),
      };
    });
  }

  return Object.freeze({
    getById,
    list,
    getFeatured,
    reorderFeatured,
    create,
    patch,
    archive,
  });
}
