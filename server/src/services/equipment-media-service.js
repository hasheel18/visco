import { maxImagesPerEquipment } from "../config/media.js";
import { CatalogueError, isDuplicateEntryError } from "./catalogue-errors.js";

const maxDisplayOrder = 4294967295;

function fail(code, message) {
  throw new CatalogueError(code, message);
}

function toRow({
  id,
  equipmentId,
  publicUrl,
  providerPublicId,
  displayOrder,
  now,
}) {
  return {
    id,
    equipment_id: equipmentId,
    public_url: publicUrl,
    provider_public_id: providerPublicId,
    display_order: displayOrder,
    created_at: now,
    updated_at: now,
  };
}

async function safeDestroy(mediaProvider, providerPublicId) {
  try {
    await mediaProvider.destroy({ providerPublicId });
  } catch {
    // Compensating cleanup is best-effort and must never mask the original error
    // or leak provider credentials into responses or logs.
  }
}

export function createEquipmentMediaService({
  equipmentRepository,
  categoriesRepository,
  imagesRepository,
  mediaProvider,
  withTransaction,
}) {
  if (
    !equipmentRepository ||
    !categoriesRepository ||
    !imagesRepository ||
    !mediaProvider ||
    typeof withTransaction !== "function"
  ) {
    throw new Error(
      "Equipment, category, image, media provider and transaction helper are required.",
    );
  }

  async function requireActiveEquipment(
    equipmentId,
    connection,
    { lock = false } = {},
  ) {
    const equipment = lock
      ? await equipmentRepository.findForUpdate(equipmentId, connection)
      : await equipmentRepository.findById(equipmentId, connection);
    if (!equipment) {
      fail("NOT_FOUND", "Equipment was not found.");
    }
    if (equipment.archived_at != null) {
      fail("ARCHIVED_RECORD", "Archived equipment cannot be modified.");
    }
    return equipment;
  }

  async function requireActiveCategory(categoryId, connection) {
    const category = await categoriesRepository.findForUpdate(
      Number(categoryId),
      connection,
    );
    if (!category) {
      fail("CATEGORY_NOT_FOUND", "Category was not found.");
    }
    if (category.archived_at != null) {
      fail("CATEGORY_ARCHIVED", "Archived categories cannot be referenced.");
    }
  }

  async function list(equipmentId) {
    const equipment = await equipmentRepository.findById(equipmentId);
    if (!equipment) {
      fail("NOT_FOUND", "Equipment was not found.");
    }
    return imagesRepository.findByEquipment(equipmentId);
  }

  async function upload(equipmentId, input, { now = new Date() } = {}) {
    // Reject missing or archived equipment before contacting the provider so a
    // routine validation failure never creates an orphaned remote asset.
    await requireActiveEquipment(equipmentId, null);
    const asset = await mediaProvider.upload({
      bytes: input.bytes,
      contentType: input.contentType,
    });
    try {
      return await withTransaction(async (connection) => {
        const equipment = await requireActiveEquipment(
          equipmentId,
          connection,
          {
            lock: true,
          },
        );
        await requireActiveCategory(equipment.category_id, connection);
        const existing = await imagesRepository.findForUpdateByEquipment(
          equipmentId,
          connection,
        );
        if (existing.length >= maxImagesPerEquipment) {
          fail(
            "IMAGE_LIMIT_EXCEEDED",
            "Equipment has reached the image limit.",
          );
        }
        let displayOrder = -1;
        for (const row of existing) {
          displayOrder = Math.max(displayOrder, Number(row.display_order));
        }
        displayOrder += 1;
        if (displayOrder > maxDisplayOrder) {
          fail("ORDER_CONFLICT", "Image display order is exhausted.");
        }
        const id = await imagesRepository.insert(
          {
            equipmentId,
            publicUrl: asset.publicUrl,
            providerPublicId: asset.providerPublicId,
            displayOrder,
            now,
          },
          connection,
        );
        return toRow({
          id,
          equipmentId,
          publicUrl: asset.publicUrl,
          providerPublicId: asset.providerPublicId,
          displayOrder,
          now,
        });
      });
    } catch (error) {
      await safeDestroy(mediaProvider, asset.providerPublicId);
      if (isDuplicateEntryError(error)) {
        fail("IMAGE_CONFLICT", "Equipment image conflict occurred.");
      }
      throw error;
    }
  }

  async function reorder(equipmentId, orderedIds, { now = new Date() } = {}) {
    return withTransaction(async (connection) => {
      const equipment = await requireActiveEquipment(equipmentId, connection, {
        lock: true,
      });
      await requireActiveCategory(equipment.category_id, connection);
      const existing = await imagesRepository.findForUpdateByEquipment(
        equipmentId,
        connection,
      );
      const existingIds = new Set(existing.map((row) => Number(row.id)));
      if (
        orderedIds.length !== existingIds.size ||
        orderedIds.some((id) => !existingIds.has(id))
      ) {
        fail("ORDER_CONFLICT", "Ordered image identifiers do not match.");
      }
      const orders = orderedIds.map((id, index) => ({
        id,
        displayOrder: index,
      }));
      const updated = await imagesRepository.updateOrders(
        { equipmentId, orders, now },
        connection,
      );
      if (!updated) {
        fail("IMAGE_CONFLICT", "Equipment image conflict occurred.");
      }
      return imagesRepository.findByEquipment(equipmentId, connection);
    });
  }

  async function remove(equipmentId, imageId) {
    const removed = await withTransaction(async (connection) => {
      await requireActiveEquipment(equipmentId, connection, { lock: true });
      const existing = await imagesRepository.findForUpdateByEquipment(
        equipmentId,
        connection,
      );
      const target = existing.find((row) => Number(row.id) === imageId);
      if (!target) {
        fail("NOT_FOUND", "Equipment image was not found.");
      }
      const deleted = await imagesRepository.remove(
        { id: imageId, equipmentId },
        connection,
      );
      if (!deleted) {
        fail("IMAGE_CONFLICT", "Equipment image conflict occurred.");
      }
      return target;
    });
    // Delete the database row first, then remove the provider asset. A failed
    // remote delete leaves an orphaned asset rather than a broken public URL.
    await safeDestroy(mediaProvider, removed.provider_public_id);
    return removed;
  }

  return Object.freeze({ list, upload, reorder, remove });
}
