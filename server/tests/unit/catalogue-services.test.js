import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { createCategoriesRepository } from "../../src/repositories/categories.js";
import { createEquipmentRepository } from "../../src/repositories/equipment.js";
import { CatalogueError } from "../../src/services/catalogue-errors.js";
import { createCategoryService } from "../../src/services/category-service.js";
import { createEquipmentService } from "../../src/services/equipment-service.js";

const now = new Date("2026-12-27T12:00:00.000Z");

function createFixture() {
  const stores = {
    categories: [],
    equipment: [],
    equipmentPricing: [],
    specificationTemplates: [],
    specifications: [],
    nextCategoryId: 1,
    nextEquipmentId: 1,
  };
  const connection = { stores };
  const categoriesRepository = {
    async findById(id) {
      const row = stores.categories.find((item) => item.id === id);
      return row ? { ...row } : null;
    },
    async findForUpdate(id, activeConnection) {
      assert.equal(activeConnection, connection);
      return this.findById(id);
    },
    async findMany({ includeArchived = false, parentId = undefined } = {}) {
      return stores.categories
        .filter((row) => {
          if (!includeArchived && row.archived_at !== null) return false;
          if (parentId === null) return row.parent_id === null;
          if (parentId !== undefined) return row.parent_id === parentId;
          return true;
        })
        .sort((a, b) => a.display_order - b.display_order || a.id - b.id)
        .map((row) => ({ ...row }));
    },
    async listActiveIds(parentId) {
      return (await this.findMany({ includeArchived: false, parentId })).map(
        (row) => row.id,
      );
    },
    async slugExists(slug, { exceptId = null } = {}) {
      return stores.categories.some(
        (row) => row.slug === slug && row.id !== exceptId,
      );
    },
    async countActiveChildren(parentId) {
      return stores.categories.filter(
        (row) => row.parent_id === parentId && row.archived_at === null,
      ).length;
    },
    async countActiveEquipment(categoryId) {
      return stores.equipment.filter(
        (row) => row.category_id === categoryId && row.archived_at === null,
      ).length;
    },
    async countActiveTemplates(categoryId) {
      return stores.specificationTemplates.filter(
        (row) => row.category_id === categoryId,
      ).length;
    },
    async insert(input) {
      const id = stores.nextCategoryId++;
      stores.categories.push({
        id,
        parent_id: input.parentId,
        name: input.name,
        slug: input.slug,
        description: input.description,
        display_order: input.displayOrder,
        archived_at: null,
        created_at: input.now,
        updated_at: input.now,
      });
      return id;
    },
    async update({ id, ...patch }) {
      const row = stores.categories.find((item) => item.id === id);
      Object.assign(row, {
        parent_id: patch.parentId ?? row.parent_id,
        name: patch.name ?? row.name,
        slug: patch.slug ?? row.slug,
        description: patch.description ?? row.description,
        display_order: patch.displayOrder ?? row.display_order,
        updated_at: patch.now,
      });
    },
    async setDisplayOrder({ id, displayOrder, now: at }) {
      const row = stores.categories.find((item) => item.id === id);
      row.display_order = displayOrder;
      row.updated_at = at;
    },
    async archive({ id, now: at }) {
      const row = stores.categories.find((item) => item.id === id);
      if (row.archived_at !== null) return false;
      row.archived_at = at;
      row.updated_at = at;
      return true;
    },
  };

  const equipmentRepository = {
    async findById(id) {
      const row = stores.equipment.find((item) => item.id === id);
      return row ? { ...row } : null;
    },
    async findForUpdate(id, activeConnection) {
      assert.equal(activeConnection, connection);
      return this.findById(id);
    },
    async findPage({
      includeArchived = false,
      categoryId = null,
      page = 1,
      pageSize = 20,
    }) {
      const items = stores.equipment
        .filter(
          (row) =>
            (includeArchived || row.archived_at === null) &&
            (categoryId === null || row.category_id === categoryId),
        )
        .slice((page - 1) * pageSize, page * pageSize)
        .map((row) => ({ ...row }));
      return { items, total: items.length };
    },
    async slugExists(slug, { exceptId = null } = {}) {
      return stores.equipment.some(
        (row) => row.slug === slug && row.id !== exceptId,
      );
    },
    async insert(input) {
      const id = stores.nextEquipmentId++;
      stores.equipment.push({
        id,
        category_id: input.categoryId,
        name: input.name,
        slug: input.slug,
        description: input.description,
        tracking_mode: input.trackingMode,
        pricing_mode: input.pricingMode,
        featured_order: null,
        archived_at: null,
        created_at: input.now,
        updated_at: input.now,
      });
      return id;
    },
    async update({ id, ...patch }) {
      const row = stores.equipment.find((item) => item.id === id);
      Object.assign(row, {
        category_id: patch.categoryId ?? row.category_id,
        name: patch.name ?? row.name,
        slug: patch.slug ?? row.slug,
        description: patch.description ?? row.description,
        tracking_mode: patch.trackingMode ?? row.tracking_mode,
        pricing_mode: patch.pricingMode ?? row.pricing_mode,
        updated_at: patch.now,
      });
    },
    async archive({ id, now: at }) {
      const row = stores.equipment.find((item) => item.id === id);
      if (row.archived_at !== null) return false;
      row.archived_at = at;
      row.updated_at = at;
      return true;
    },
  };

  const equipmentPricingRepository = {
    async findByEquipment(equipmentId) {
      return stores.equipmentPricing
        .filter((row) => row.equipment_id === equipmentId)
        .map((row) => ({ ...row }));
    },
    async findForUpdateByEquipment(equipmentId, activeConnection) {
      assert.equal(activeConnection, connection);
      return this.findByEquipment(equipmentId);
    },
    async insert({ equipmentId, period, amount, now: at }) {
      const id = stores.equipmentPricing.length + 1;
      stores.equipmentPricing.push({
        id,
        equipment_id: equipmentId,
        period,
        amount,
        active: 1,
        created_at: at,
        updated_at: at,
      });
      return id;
    },
    async deactivateAll({ equipmentId, now: at }) {
      let affected = 0;
      for (const row of stores.equipmentPricing) {
        if (row.equipment_id === equipmentId && row.active === 1) {
          row.active = 0;
          row.updated_at = at;
          affected += 1;
        }
      }
      return affected;
    },
  };

  const specificationsRepository = {
    async countByEquipment(equipmentId, activeConnection) {
      assert.equal(activeConnection, connection);
      return stores.specifications.filter(
        (row) => row.equipment_id === equipmentId,
      ).length;
    },
  };

  const withTransaction = async (callback) => callback(connection);
  const categoryService = createCategoryService({
    repository: categoriesRepository,
    withTransaction,
  });
  const equipmentService = createEquipmentService({
    equipmentRepository,
    categoriesRepository,
    pricingRepository: equipmentPricingRepository,
    specificationsRepository,
    withTransaction,
  });

  return {
    stores,
    connection,
    categoriesRepository,
    equipmentRepository,
    equipmentPricingRepository,
    specificationsRepository,
    categoryService,
    equipmentService,
    withTransaction,
  };
}

function expectCatalogueError(promise, code) {
  return assert.rejects(promise, (error) => {
    assert.ok(error instanceof CatalogueError);
    assert.equal(error.code, code);
    return true;
  });
}

function categoryInput(overrides = {}) {
  return {
    name: "Lights",
    slug: "lights",
    description: null,
    parentId: null,
    displayOrder: 0,
    ...overrides,
  };
}

function equipmentInput(overrides = {}) {
  const input = {
    categoryId: 1,
    name: "Spot Light",
    slug: "spot-light",
    description: null,
    trackingMode: "individual",
    pricingMode: "rates",
    rates: [{ period: "hourly", amount: "1500.00" }],
    ...overrides,
  };
  if (input.pricingMode === "inquiry_only") {
    delete input.rates;
  }
  return input;
}

describe("category service business rules", () => {
  it("enforces two levels, parent validity and slug uniqueness", async () => {
    const { categoryService } = createFixture();
    const top = await categoryService.create(categoryInput(), { now });
    assert.equal(top.id, 1);
    const child = await categoryService.create(
      categoryInput({ name: "LED", slug: "led", parentId: 1 }),
      { now },
    );
    assert.equal(child.parent_id, 1);

    await expectCatalogueError(
      categoryService.create(
        categoryInput({ name: "Deep", slug: "deep", parentId: 2 }),
        { now },
      ),
      "HIERARCHY_DEPTH_EXCEEDED",
    );
    await expectCatalogueError(
      categoryService.create(
        categoryInput({ name: "Orphan", slug: "orphan", parentId: 99 }),
        { now },
      ),
      "PARENT_NOT_FOUND",
    );
    await expectCatalogueError(
      categoryService.create(categoryInput(), { now }),
      "SLUG_CONFLICT",
    );
  });

  it("maps database duplicate-key races to SLUG_CONFLICT", async () => {
    const { categoriesRepository, withTransaction } = createFixture();
    categoriesRepository.insert = async () => {
      const error = new Error("duplicate");
      error.code = "ER_DUP_ENTRY";
      throw error;
    };
    const service = createCategoryService({
      repository: categoriesRepository,
      withTransaction,
    });
    await expectCatalogueError(
      service.create(categoryInput(), { now }),
      "SLUG_CONFLICT",
    );
  });

  it("prevents self-parent and descendant cycles on PATCH", async () => {
    const { categoryService } = createFixture();
    await categoryService.create(categoryInput(), { now });
    await categoryService.create(
      categoryInput({ name: "LED", slug: "led", parentId: 1 }),
      { now },
    );

    await expectCatalogueError(
      categoryService.patch(1, { parentId: 1 }, { now }),
      "CATEGORY_CYCLE",
    );
    await expectCatalogueError(
      categoryService.patch(1, { parentId: 2 }, { now }),
      "HIERARCHY_DEPTH_EXCEEDED",
    );
    const patched = await categoryService.patch(
      2,
      { parentId: null, displayOrder: 3 },
      { now },
    );
    assert.equal(patched.parent_id, null);
    assert.equal(patched.display_order, 3);
  });

  it("denies corrupt legacy ancestor chains defensively", async () => {
    const fixture = createFixture();
    const { stores, categoryService } = fixture;
    stores.categories.push(
      { id: 10, parent_id: 11, slug: "c10", archived_at: null },
      { id: 11, parent_id: 10, slug: "c11", archived_at: null },
    );
    await expectCatalogueError(
      categoryService.patch(10, { parentId: 11 }, { now }),
      "HIERARCHY_DEPTH_EXCEEDED",
    );
  });

  it("rejects archived parents, archived records and conflicting slugs", async () => {
    const { stores, categoryService } = createFixture();
    await categoryService.create(categoryInput(), { now });
    await categoryService.create(
      categoryInput({ name: "LED", slug: "led", parentId: 1 }),
      { now },
    );
    stores.categories[0].archived_at = "2026-12-27 11:00:00.000000";

    await expectCatalogueError(
      categoryService.create(
        categoryInput({ name: "New", slug: "new", parentId: 1 }),
        { now },
      ),
      "CATEGORY_ARCHIVED",
    );
    await expectCatalogueError(
      categoryService.patch(1, { name: "X" }, { now }),
      "ARCHIVED_RECORD",
    );
    await expectCatalogueError(
      categoryService.patch(2, { slug: "lights" }, { now }),
      "SLUG_CONFLICT",
    );
  });

  it("orders complete active sets and rolls back on invalid sets", async () => {
    const { stores, categoryService } = createFixture();
    await categoryService.create(categoryInput({ displayOrder: 0 }), { now });
    await categoryService.create(
      categoryInput({ name: "B", slug: "b", displayOrder: 1 }),
      { now },
    );
    await categoryService.create(
      categoryInput({ name: "C", slug: "c", displayOrder: 2 }),
      { now },
    );
    stores.categories[1].archived_at = "2026-12-27 11:00:00.000000";

    await expectCatalogueError(
      categoryService.reorder(
        { parentId: null, orderedIds: [1, 2, 3] },
        { now },
      ),
      "ORDER_CONFLICT",
    );
    assert.equal(stores.categories[0].display_order, 0);

    const ordered = await categoryService.reorder(
      { parentId: null, orderedIds: [3, 1] },
      { now },
    );
    assert.deepEqual(
      ordered.map((row) => row.id),
      [3, 1],
    );
    assert.equal(stores.categories[2].display_order, 0);
    assert.equal(stores.categories[0].display_order, 1);
  });

  it("blocks archiving parents with active children or equipment", async () => {
    const fixture = createFixture();
    const { categoryService, equipmentService } = fixture;
    await categoryService.create(categoryInput(), { now });
    await categoryService.create(
      categoryInput({ name: "LED", slug: "led", parentId: 1 }),
      { now },
    );
    await expectCatalogueError(
      categoryService.archive(1, { now }),
      "CATEGORY_HAS_ACTIVE_CHILDREN",
    );

    await categoryService.archive(2, { now });
    await equipmentService.create(equipmentInput(), { now });
    await expectCatalogueError(
      categoryService.archive(1, { now }),
      "CATEGORY_IN_USE",
    );

    await equipmentService.archive(1, { now });
    fixture.stores.specificationTemplates.push({
      id: 1,
      category_id: 1,
      name: "Operating Weight",
      value_type: "number",
      unit: "kg",
      required: 0,
      display_order: 0,
    });
    await expectCatalogueError(
      categoryService.archive(1, { now }),
      "CATEGORY_HAS_TEMPLATES",
    );
    fixture.stores.specificationTemplates.length = 0;

    const archived = await categoryService.archive(1, { now });
    assert.equal(
      archived.archived_at,
      now.toISOString().replace("T", " ").replace("Z", ""),
    );
    await expectCatalogueError(
      categoryService.archive(1, { now }),
      "ALREADY_ARCHIVED",
    );
  });
});

describe("equipment service business rules", () => {
  it("validates active category references, modes and slugs", async () => {
    const { stores, categoryService, equipmentService } = createFixture();
    await categoryService.create(categoryInput(), { now });
    await categoryService.create(
      categoryInput({ name: "LED", slug: "led", parentId: 1 }),
      { now },
    );

    const created = await equipmentService.create(equipmentInput(), { now });
    assert.equal(created.tracking_mode, "individual");
    assert.equal(created.pricing_mode, "rates");
    assert.equal(stores.equipmentPricing.length, 1);
    assert.equal(stores.equipmentPricing[0].amount, "1500.00");

    await assert.rejects(
      equipmentService.create(
        equipmentInput({ name: "NoRates", slug: "no-rates", rates: [] }),
        { now },
      ),
      (error) => error.code === "VALIDATION_ERROR",
    );
    await assert.rejects(
      equipmentService.create(
        equipmentInput({ name: "BadRates", slug: "bad-rates", rates: null }),
        { now },
      ),
      (error) => error.code === "VALIDATION_ERROR",
    );

    await expectCatalogueError(
      equipmentService.create(
        equipmentInput({ name: "Other", slug: "other", categoryId: 99 }),
        { now },
      ),
      "CATEGORY_NOT_FOUND",
    );
    await expectCatalogueError(
      equipmentService.create(equipmentInput(), { now }),
      "SLUG_CONFLICT",
    );
    stores.categories[1].archived_at = "2026-12-27 11:00:00.000000";
    await expectCatalogueError(
      equipmentService.create(
        equipmentInput({ name: "Other", slug: "other", categoryId: 2 }),
        { now },
      ),
      "CATEGORY_ARCHIVED",
    );
  });

  it("maps duplicate-key races to SLUG_CONFLICT", async () => {
    const fixture = createFixture();
    await fixture.categoryService.create(categoryInput(), { now });
    fixture.equipmentRepository.insert = async () => {
      const error = new Error("duplicate");
      error.errno = 1062;
      throw error;
    };
    await expectCatalogueError(
      fixture.equipmentService.create(equipmentInput(), { now }),
      "SLUG_CONFLICT",
    );
  });

  it("enforces archived immutability and validates PATCH references", async () => {
    const { stores, categoryService, equipmentService } = createFixture();
    await categoryService.create(categoryInput(), { now });
    await categoryService.create(
      categoryInput({ name: "LED", slug: "led", parentId: 1 }),
      { now },
    );
    await equipmentService.create(equipmentInput(), { now });
    await equipmentService.create(
      equipmentInput({
        name: "Flood",
        slug: "flood",
        pricingMode: "inquiry_only",
      }),
      { now },
    );

    await expectCatalogueError(
      equipmentService.patch(1, { slug: "flood" }, { now }),
      "SLUG_CONFLICT",
    );
    await expectCatalogueError(
      equipmentService.patch(1, { categoryId: 99 }, { now }),
      "CATEGORY_NOT_FOUND",
    );
    const patched = await equipmentService.patch(
      1,
      { trackingMode: "bulk", pricingMode: "inquiry_only" },
      { now },
    );
    assert.equal(patched.tracking_mode, "bulk");
    assert.equal(patched.pricing_mode, "inquiry_only");
    assert.equal(stores.equipmentPricing[0].active, 0);

    await expectCatalogueError(
      equipmentService.patch(1, { pricingMode: "rates" }, { now }),
      "PRICING_TRANSITION_INVALID",
    );
    const idempotent = await equipmentService.patch(
      1,
      { pricingMode: "inquiry_only" },
      { now },
    );
    assert.equal(idempotent.pricing_mode, "inquiry_only");

    const archived = await equipmentService.archive(1, { now });
    assert.notEqual(archived.archived_at, null);
    await expectCatalogueError(
      equipmentService.archive(1, { now }),
      "ALREADY_ARCHIVED",
    );
    await expectCatalogueError(
      equipmentService.patch(1, { name: "Changed" }, { now }),
      "ARCHIVED_RECORD",
    );
  });

  it("rejects category changes while specifications exist and allows them otherwise", async () => {
    const fixture = createFixture();
    await fixture.categoryService.create(categoryInput(), { now });
    await fixture.categoryService.create(
      categoryInput({ name: "LED", slug: "led", parentId: 1 }),
      { now },
    );
    await fixture.equipmentService.create(equipmentInput(), { now });
    const allowed = await fixture.equipmentService.patch(
      1,
      { categoryId: 2 },
      { now },
    );
    assert.equal(allowed.category_id, 2);

    fixture.stores.specifications.push({ id: 5, equipment_id: 1 });
    await expectCatalogueError(
      fixture.equipmentService.patch(1, { categoryId: 1 }, { now }),
      "CATEGORY_CHANGE_WITH_SPECIFICATIONS",
    );
    assert.equal(fixture.stores.equipment[0].category_id, 2);
    assert.equal(fixture.stores.specifications.length, 1);
  });

  it("uses real repository SQL helpers for UTC formatting", async () => {
    const categoriesRepository = createCategoriesRepository();
    const equipmentRepository = createEquipmentRepository();
    assert.equal(typeof categoriesRepository.findForUpdate, "function");
    assert.equal(typeof equipmentRepository.findPublicBySlug, "function");
  });
});
