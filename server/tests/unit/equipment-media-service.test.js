import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { maxImagesPerEquipment } from "../../src/config/media.js";
import { createEquipmentMediaService } from "../../src/services/equipment-media-service.js";

const now = new Date("2026-12-27T10:20:30.123Z");

function createFixture({
  equipment = { id: 7, category_id: 1, archived_at: null },
  category = { id: 1, archived_at: null },
  images = [],
  nextId = 100,
  provider = null,
} = {}) {
  const calls = { provider: [], sql: [] };
  const mediaProvider =
    provider ??
    Object.freeze({
      async upload() {
        calls.provider.push("upload");
        return {
          publicUrl: "https://res.cloudinary.com/demo/image/upload/asset-1.jpg",
          providerPublicId: "visco/equipment/asset-1",
        };
      },
      async destroy() {
        calls.provider.push("destroy");
      },
    });
  const equipmentRepository = {
    async findById(id) {
      calls.sql.push(`equipment.findById:${id}`);
      return id === equipment.id ? { ...equipment } : null;
    },
    async findForUpdate(id) {
      calls.sql.push(`equipment.findForUpdate:${id}`);
      return id === equipment.id ? { ...equipment } : null;
    },
  };
  const categoriesRepository = {
    async findForUpdate(id) {
      calls.sql.push(`categories.findForUpdate:${id}`);
      return id === category.id ? { ...category } : null;
    },
  };
  const imagesRepository = {
    async findByEquipment() {
      return [...images].sort(
        (a, b) => a.display_order - b.display_order || a.id - b.id,
      );
    },
    async findForUpdateByEquipment() {
      return [...images].sort((a, b) => a.id - b.id);
    },
    async insert(row) {
      const id = nextId;
      images.push({
        id,
        equipment_id: row.equipmentId,
        public_url: row.publicUrl,
        provider_public_id: row.providerPublicId,
        display_order: row.displayOrder,
        created_at: row.now,
        updated_at: row.now,
      });
      return id;
    },
    async updateOrders({ orders }) {
      for (const { id, displayOrder } of orders) {
        const target = images.find((row) => row.id === id);
        if (!target) return false;
        target.display_order = displayOrder;
      }
      return true;
    },
    async remove({ id }) {
      const index = images.findIndex((row) => row.id === id);
      if (index < 0) return false;
      images.splice(index, 1);
      return true;
    },
  };
  const withTransaction = async (callback) => {
    const snapshot = structuredClone(images);
    try {
      return await callback({ name: "transaction" });
    } catch (error) {
      images.splice(0, images.length, ...snapshot);
      throw error;
    }
  };
  const service = createEquipmentMediaService({
    equipmentRepository,
    categoriesRepository,
    imagesRepository,
    mediaProvider,
    withTransaction,
  });
  return { service, images, calls, mediaProvider };
}

const uploadInput = {
  contentType: "image/png",
  bytes: Buffer.from([0x89, 0x50, 0x4e, 0x47]),
};

describe("equipment media service", () => {
  it("uploads, appends display order, lists and preserves primary semantics", async () => {
    const fixture = createFixture();
    const first = await fixture.service.upload(7, uploadInput, { now });
    assert.equal(first.display_order, 0);
    assert.equal(first.provider_public_id, "visco/equipment/asset-1");
    assert.deepEqual(fixture.calls.provider, ["upload"]);

    const second = await fixture.service.upload(7, uploadInput, { now });
    assert.equal(second.display_order, 1);
    const list = await fixture.service.list(7);
    assert.deepEqual(
      list.map((row) => row.id),
      [first.id, second.id],
    );
  });

  it("compensates with provider destroy when the database transaction fails", async () => {
    const fixture = createFixture();
    const failing = {
      ...fixture,
      service: createEquipmentMediaService({
        equipmentRepository: {
          async findById() {
            return { id: 7, category_id: 1, archived_at: null };
          },
          async findForUpdate() {
            return { id: 7, category_id: 1, archived_at: null };
          },
        },
        categoriesRepository: {
          async findForUpdate() {
            return { id: 1, archived_at: null };
          },
        },
        imagesRepository: {
          async findForUpdateByEquipment() {
            return [];
          },
          async insert() {
            const error = new Error("duplicate");
            error.code = "ER_DUP_ENTRY";
            throw error;
          },
        },
        mediaProvider: fixture.mediaProvider,
        withTransaction: async (callback) => callback({}),
      }),
    };
    await assert.rejects(
      failing.service.upload(7, uploadInput, { now }),
      (error) => error.code === "IMAGE_CONFLICT",
    );
    assert.deepEqual(fixture.calls.provider, ["upload", "destroy"]);
  });

  it("rejects archived equipment before contacting the provider and enforces limits", async () => {
    const archived = createFixture({
      equipment: {
        id: 7,
        category_id: 1,
        archived_at: "2026-12-01 00:00:00.000",
      },
    });
    await assert.rejects(
      archived.service.upload(7, uploadInput, { now }),
      (error) => error.code === "ARCHIVED_RECORD",
    );
    assert.deepEqual(archived.calls.provider, []);

    const full = createFixture({
      images: Array.from({ length: maxImagesPerEquipment }, (_, index) => ({
        id: index + 1,
        equipment_id: 7,
        provider_public_id: `asset-${index}`,
        display_order: index,
      })),
    });
    await assert.rejects(
      full.service.upload(7, uploadInput, { now }),
      (error) => error.code === "IMAGE_LIMIT_EXCEEDED",
    );
    assert.deepEqual(full.calls.provider, ["upload", "destroy"]);
  });

  it("reorders the full image set and validates exact membership", async () => {
    const fixture = createFixture({
      images: [
        { id: 1, equipment_id: 7, provider_public_id: "a", display_order: 0 },
        { id: 2, equipment_id: 7, provider_public_id: "b", display_order: 1 },
      ],
    });
    const reordered = await fixture.service.reorder(7, [2, 1], { now });
    assert.deepEqual(
      reordered.map((row) => [row.id, row.display_order]),
      [
        [2, 0],
        [1, 1],
      ],
    );
    await assert.rejects(
      fixture.service.reorder(7, [1], { now }),
      (error) => error.code === "ORDER_CONFLICT",
    );
  });

  it("removes the database row then best-effort destroys the provider asset", async () => {
    const fixture = createFixture({
      images: [
        { id: 1, equipment_id: 7, provider_public_id: "a", display_order: 0 },
      ],
    });
    const removed = await fixture.service.remove(7, 1, { now });
    assert.equal(removed.id, 1);
    assert.deepEqual(fixture.calls.provider, ["destroy"]);
    assert.equal(fixture.images.length, 0);

    const failingCleanup = createFixture({
      images: [
        { id: 1, equipment_id: 7, provider_public_id: "a", display_order: 0 },
      ],
      provider: {
        async upload() {
          throw new Error("unused");
        },
        async destroy() {
          throw new Error("provider offline");
        },
      },
    });
    const deleted = await failingCleanup.service.remove(7, 1, { now });
    assert.equal(deleted.id, 1);
    await assert.rejects(
      failingCleanup.service.remove(7, 1, { now }),
      (error) => error.code === "NOT_FOUND",
    );
  });
});
