import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { createCategoryService } from "../../src/services/category-service.js";
import { CatalogueError } from "../../src/services/catalogue-errors.js";
import { createSpecificationTemplateService } from "../../src/services/specification-template-service.js";
import {
  validateTemplateCreate,
  validateTemplatePatch,
} from "../../src/validators/specification-templates.js";

const now = new Date("2026-12-27T12:00:00.000Z");
const utc = "2026-12-27 12:00:00.000";

function createFixture({
  archivedCategory = false,
  failOnWrite = Number.MAX_SAFE_INTEGER,
} = {}) {
  const stores = {
    calls: [],
    rollback: 0,
    commit: 0,
    categories: [
      {
        id: 1,
        parent_id: null,
        name: "Excavators",
        slug: "excavators",
        description: null,
        display_order: 0,
        archived_at: archivedCategory ? utc : null,
        created_at: utc,
        updated_at: utc,
      },
    ],
    templates: [],
    specifications: [],
    nextTemplateId: 1,
  };
  let writes = 0;

  function guardWrite() {
    writes += 1;
    if (writes > failOnWrite) {
      const error = new Error("injected write failure");
      error.code = "ER_LOCK_DEADLOCK";
      throw error;
    }
  }

  const categoriesRepository = {
    async findById(id) {
      stores.calls.push("category.findById");
      const row = stores.categories.find((item) => item.id === id);
      return row ? { ...row } : null;
    },
    async findForUpdate(id, connection) {
      assert.equal(connection, stores);
      stores.calls.push("category.findForUpdate");
      return this.findById(id);
    },
    async countActiveChildren() {
      return 0;
    },
    async countActiveEquipment() {
      return 0;
    },
    async countActiveTemplates(categoryId, connection) {
      assert.equal(connection, stores);
      stores.calls.push("category.countActiveTemplates");
      return stores.templates.filter((row) => row.category_id === categoryId)
        .length;
    },
    async archive({ id, now: at }, connection) {
      assert.equal(connection, stores);
      guardWrite();
      stores.calls.push("category.archive");
      const row = stores.categories.find((item) => item.id === id);
      row.archived_at = at;
      row.updated_at = at;
      return true;
    },
  };

  const templatesRepository = {
    async findById(id) {
      stores.calls.push("template.findById");
      const row = stores.templates.find((item) => item.id === id);
      return row ? { ...row } : null;
    },
    async findForUpdate(id, connection) {
      assert.equal(connection, stores);
      stores.calls.push("template.findForUpdate");
      return this.findById(id);
    },
    async findByCategory(categoryId, connection = null) {
      if (connection) assert.equal(connection, stores);
      stores.calls.push("template.findByCategory");
      return stores.templates
        .filter((row) => row.category_id === categoryId)
        .sort((a, b) => a.display_order - b.display_order || a.id - b.id)
        .map((row) => ({ ...row }));
    },
    async findForUpdateByCategory(categoryId, connection) {
      assert.equal(connection, stores);
      stores.calls.push("template.findForUpdateByCategory");
      return stores.templates
        .filter((row) => row.category_id === categoryId)
        .sort((a, b) => a.id - b.id)
        .map((row) => ({ ...row }));
    },
    async nameExists(categoryId, name, { exceptId = null, connection } = {}) {
      if (connection) assert.equal(connection, stores);
      stores.calls.push("template.nameExists");
      return stores.templates.some(
        (row) =>
          row.category_id === categoryId &&
          row.name === name &&
          row.id !== exceptId,
      );
    },
    async maxDisplayOrder(categoryId, connection) {
      if (connection) assert.equal(connection, stores);
      stores.calls.push("template.maxDisplayOrder");
      const rows = stores.templates.filter(
        (row) => row.category_id === categoryId,
      );
      return rows.length === 0
        ? -1
        : Math.max(...rows.map((row) => row.display_order));
    },
    async countByCategory(categoryId, connection = null) {
      if (connection) assert.equal(connection, stores);
      return stores.templates.filter((row) => row.category_id === categoryId)
        .length;
    },
    async countByTemplate(templateId, connection = null) {
      if (connection) assert.equal(connection, stores);
      stores.calls.push("template.countByTemplate");
      return stores.specifications.filter(
        (row) => row.template_id === templateId,
      ).length;
    },
    async findSpecificationsForUpdateByTemplate(templateId, connection) {
      assert.equal(connection, stores);
      stores.calls.push("specification.findForUpdateByTemplate");
      return stores.specifications
        .filter((row) => row.template_id === templateId)
        .sort((a, b) => a.id - b.id)
        .map((row) => ({ ...row }));
    },
    async detachSpecificationsByTemplate(
      { templateId, name, unit, now: at },
      connection,
    ) {
      assert.equal(connection, stores);
      guardWrite();
      stores.calls.push("specification.detachByTemplate");
      let affected = 0;
      for (const row of stores.specifications) {
        if (row.template_id === templateId) {
          row.custom_name = name;
          row.custom_unit = unit;
          row.template_id = null;
          row.updated_at = at;
          affected += 1;
        }
      }
      return affected;
    },
    async insert(input, connection) {
      assert.equal(connection, stores);
      guardWrite();
      stores.calls.push("template.insert");
      const id = stores.nextTemplateId++;
      stores.templates.push({
        id,
        category_id: input.categoryId,
        name: input.name,
        value_type: input.valueType,
        unit: input.unit ?? null,
        required: input.required ? 1 : 0,
        display_order: input.displayOrder,
        created_at: input.now,
        updated_at: input.now,
      });
      return id;
    },
    async update({ id, categoryId, ...patch }, connection) {
      assert.equal(connection, stores);
      guardWrite();
      stores.calls.push("template.update");
      const row = stores.templates.find(
        (item) => item.id === id && item.category_id === categoryId,
      );
      if (!row) return false;
      Object.assign(row, {
        name: patch.name ?? row.name,
        value_type: patch.valueType ?? row.value_type,
        unit: patch.unit !== undefined ? patch.unit : row.unit,
        required:
          patch.required !== undefined
            ? patch.required
              ? 1
              : 0
            : row.required,
        display_order: patch.displayOrder ?? row.display_order,
        updated_at: patch.now,
      });
      return true;
    },
    async setDisplayOrder(
      { id, categoryId, displayOrder, now: at },
      connection,
    ) {
      assert.equal(connection, stores);
      guardWrite();
      stores.calls.push(`template.setDisplayOrder:${id}`);
      const row = stores.templates.find(
        (item) => item.id === id && item.category_id === categoryId,
      );
      if (!row) return false;
      row.display_order = displayOrder;
      row.updated_at = at;
      return true;
    },
    async remove({ id, categoryId }, connection) {
      assert.equal(connection, stores);
      guardWrite();
      stores.calls.push("template.remove");
      const index = stores.templates.findIndex(
        (item) => item.id === id && item.category_id === categoryId,
      );
      if (index === -1) return false;
      stores.templates.splice(index, 1);
      return true;
    },
  };

  const withTransaction = async (callback) => {
    const snapshot = JSON.stringify({
      categories: stores.categories,
      templates: stores.templates,
      specifications: stores.specifications,
      nextTemplateId: stores.nextTemplateId,
    });
    try {
      const result = await callback(stores);
      stores.commit += 1;
      return result;
    } catch (error) {
      const state = JSON.parse(snapshot);
      stores.categories.splice(
        0,
        stores.categories.length,
        ...state.categories,
      );
      stores.templates.splice(0, stores.templates.length, ...state.templates);
      stores.specifications.splice(
        0,
        stores.specifications.length,
        ...state.specifications,
      );
      stores.nextTemplateId = state.nextTemplateId;
      stores.rollback += 1;
      throw error;
    }
  };

  const templateService = createSpecificationTemplateService({
    categoriesRepository,
    templatesRepository,
    withTransaction,
  });
  const categoryService = createCategoryService({
    repository: categoriesRepository,
    withTransaction,
  });

  return {
    stores,
    categoriesRepository,
    templatesRepository,
    templateService,
    categoryService,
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

function linkedSpecification(overrides = {}) {
  return {
    id: 20,
    equipment_id: 7,
    template_id: 1,
    value_type: "number",
    value_text: null,
    value_number: "12500.000000",
    value_boolean: null,
    value_date: null,
    custom_name: null,
    custom_unit: null,
    display_order: 3,
    created_at: utc,
    updated_at: utc,
    ...overrides,
  };
}

describe("specification template service", () => {
  it("reads category-local templates and single templates including archived categories", async () => {
    const fixture = createFixture({ archivedCategory: true });
    fixture.stores.templates.push({
      id: 1,
      category_id: 1,
      name: "Engine Power",
      value_type: "number",
      unit: "kW",
      required: 0,
      display_order: 0,
      created_at: utc,
      updated_at: utc,
    });

    const items = await fixture.templateService.getByCategory(1);
    assert.equal(items.length, 1);
    assert.equal(items[0].name, "Engine Power");
    assert.equal(
      (await fixture.templateService.getById(1)).value_type,
      "number",
    );
    await expectCatalogueError(
      fixture.templateService.getByCategory(99),
      "CATEGORY_NOT_FOUND",
    );
    await expectCatalogueError(
      fixture.templateService.getById(99),
      "NOT_FOUND",
    );
    assert.equal(fixture.stores.commit, 0);
  });

  it("appends display order on create and enforces name uniqueness", async () => {
    const fixture = createFixture();
    const first = await fixture.templateService.create(
      1,
      validateTemplateCreate({
        name: "Power",
        valueType: "number",
        unit: "kW",
      }),
      { now },
    );
    const second = await fixture.templateService.create(
      1,
      validateTemplateCreate({
        name: "Fuel Type",
        valueType: "text",
        required: true,
      }),
      { now },
    );
    assert.equal(first.display_order, 0);
    assert.equal(second.display_order, 1);
    assert.equal(first.required, false);
    assert.equal(second.required, true);
    assert.deepEqual(
      fixture.stores.calls.filter((call) => call === "category.findForUpdate")
        .length,
      2,
    );

    await expectCatalogueError(
      fixture.templateService.create(
        1,
        validateTemplateCreate({ name: "Power", valueType: "text" }),
        { now },
      ),
      "TEMPLATE_NAME_CONFLICT",
    );
    await expectCatalogueError(
      fixture.templateService.create(
        1,
        {
          ...validateTemplateCreate({ name: "Duplicate", valueType: "text" }),
          name: "Fuel Type",
        },
        { now },
      ),
      "TEMPLATE_NAME_CONFLICT",
    );
    assert.equal(fixture.stores.templates.length, 2);
  });

  it("rejects mutations on archived categories and maps duplicate-key races", async () => {
    const fixture = createFixture({ archivedCategory: true });
    await expectCatalogueError(
      fixture.templateService.create(
        1,
        validateTemplateCreate({ name: "Power", valueType: "number" }),
        { now },
      ),
      "CATEGORY_ARCHIVED",
    );

    fixture.stores.categories[0].archived_at = null;
    fixture.stores.rollback = 0;
    fixture.templatesRepository.insert = async () => {
      const error = new Error("duplicate");
      error.code = "ER_DUP_ENTRY";
      throw error;
    };
    await expectCatalogueError(
      fixture.templateService.create(
        1,
        validateTemplateCreate({ name: "Power", valueType: "number" }),
        { now },
      ),
      "TEMPLATE_NAME_CONFLICT",
    );
    assert.equal(fixture.stores.rollback, 1);
  });

  it("patches fields, promotes optional to required and guards value-type changes", async () => {
    const fixture = createFixture();
    await fixture.templateService.create(
      1,
      validateTemplateCreate({
        name: "Power",
        valueType: "number",
        unit: "kW",
      }),
      { now },
    );
    fixture.stores.specifications.push(linkedSpecification());

    await expectCatalogueError(
      fixture.templateService.patch(
        1,
        validateTemplatePatch({ valueType: "text" }),
        { now },
      ),
      "TEMPLATE_HAS_VALUES",
    );

    const promoted = await fixture.templateService.patch(
      1,
      validateTemplatePatch({ required: true, unit: null }),
      { now },
    );
    assert.equal(promoted.required, true);
    assert.equal(promoted.unit, null);
    assert.equal(fixture.stores.specifications.length, 1);

    fixture.stores.specifications.length = 0;
    const retyped = await fixture.templateService.patch(
      1,
      validateTemplatePatch({ valueType: "text" }),
      { now },
    );
    assert.equal(retyped.value_type, "text");
  });

  it("validates exact full-set reorder and updates in deterministic ID order", async () => {
    const fixture = createFixture();
    for (const name of ["A", "B", "C"]) {
      await fixture.templateService.create(
        1,
        validateTemplateCreate({ name, valueType: "text" }),
        { now },
      );
    }
    storesReset(fixture.stores.calls);

    await expectCatalogueError(
      fixture.templateService.reorder(1, [3, 1], { now }),
      "ORDER_CONFLICT",
    );
    const ordered = await fixture.templateService.reorder(1, [3, 1, 2], {
      now,
    });
    assert.deepEqual(
      ordered.map((row) => [row.id, row.display_order]),
      [
        [3, 0],
        [1, 1],
        [2, 2],
      ],
    );
    assert.deepEqual(
      fixture.stores.calls.filter((call) =>
        call.startsWith("template.setDisplayOrder:"),
      ),
      [
        "template.setDisplayOrder:1",
        "template.setDisplayOrder:2",
        "template.setDisplayOrder:3",
      ],
    );
  });

  it("deletes a template after detaching linked specifications with preserved values", async () => {
    const fixture = createFixture();
    await fixture.templateService.create(
      1,
      validateTemplateCreate({
        name: "Operating Weight",
        valueType: "number",
        unit: "kg",
      }),
      { now },
    );
    fixture.stores.specifications.push(
      linkedSpecification({
        id: 20,
        value_number: "12500.000000",
        display_order: 3,
      }),
      linkedSpecification({
        id: 21,
        value_type: "date",
        value_number: null,
        value_date: "2026-12-27",
        display_order: 5,
      }),
    );
    storesReset(fixture.stores.calls);

    const result = await fixture.templateService.remove(1, { now });
    assert.equal(result.detached, 2);
    assert.deepEqual(Object.keys(result.template).sort(), [
      "category_id",
      "created_at",
      "display_order",
      "id",
      "name",
      "required",
      "unit",
      "updated_at",
      "value_type",
    ]);
    assert.equal(result.template.name, "Operating Weight");
    assert.equal(result.template.unit, "kg");
    assert.equal(fixture.stores.templates.length, 0);
    assert.deepEqual(
      fixture.stores.specifications.map((row) => [
        row.id,
        row.template_id,
        row.custom_name,
        row.custom_unit,
        row.value_type,
        row.value_number,
        row.value_date,
        row.display_order,
      ]),
      [
        [20, null, "Operating Weight", "kg", "number", "12500.000000", null, 3],
        [21, null, "Operating Weight", "kg", "date", null, "2026-12-27", 5],
      ],
    );
    assert.deepEqual(fixture.stores.calls, [
      "template.findById",
      "category.findForUpdate",
      "category.findById",
      "template.findForUpdate",
      "template.findById",
      "specification.findForUpdateByTemplate",
      "specification.detachByTemplate",
      "template.remove",
    ]);
  });

  it("rolls back every detachment and deletion when any write fails", async () => {
    const fixture = createFixture({ failOnWrite: 1 });
    await fixture.templateService.create(
      1,
      validateTemplateCreate({
        name: "Operating Weight",
        valueType: "number",
        unit: "kg",
      }),
      { now },
    );
    fixture.stores.specifications.push(linkedSpecification());
    fixture.stores.rollback = 0;
    fixture.stores.commit = 0;

    await assert.rejects(
      fixture.templateService.remove(1, { now }),
      /injected write failure/,
    );
    assert.equal(fixture.stores.rollback, 1);
    assert.equal(fixture.stores.commit, 0);
    assert.equal(fixture.stores.templates.length, 1);
    assert.equal(fixture.stores.specifications[0].template_id, 1);
    assert.equal(fixture.stores.specifications[0].custom_name, null);

    // Failure on template deletion after detachment also rolls back the detachment.
    const lateFailure = createFixture({ failOnWrite: 2 });
    await lateFailure.templateService.create(
      1,
      validateTemplateCreate({
        name: "Operating Weight",
        valueType: "number",
        unit: "kg",
      }),
      { now },
    );
    lateFailure.stores.specifications.push(linkedSpecification());
    lateFailure.stores.rollback = 0;
    await assert.rejects(
      lateFailure.templateService.remove(1, { now }),
      /injected write failure/,
    );
    assert.equal(lateFailure.stores.rollback, 1);
    assert.equal(lateFailure.stores.templates.length, 1);
    assert.equal(lateFailure.stores.specifications[0].template_id, 1);
  });

  it("blocks category archival while templates exist on the same connection", async () => {
    const fixture = createFixture();
    await fixture.templateService.create(
      1,
      validateTemplateCreate({
        name: "Power",
        valueType: "number",
        required: false,
      }),
      { now },
    );
    storesReset(fixture.stores.calls);

    await expectCatalogueError(
      fixture.categoryService.archive(1, { now }),
      "CATEGORY_HAS_TEMPLATES",
    );
    assert.deepEqual(fixture.stores.calls, [
      "category.findForUpdate",
      "category.findById",
      "category.countActiveTemplates",
    ]);
    assert.equal(fixture.stores.categories[0].archived_at, null);
  });
});

function storesReset(calls) {
  calls.length = 0;
}
