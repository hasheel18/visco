import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { createEquipmentSpecificationsService } from "../../src/services/equipment-specifications-service.js";
import { CatalogueError } from "../../src/services/catalogue-errors.js";
import { ValidationError } from "../../src/validators/catalogue.js";
import { validateSpecificationPut } from "../../src/validators/equipment-specifications.js";

const now = new Date("2026-12-27T12:00:00.000Z");
const utc = "2026-12-27 12:00:00.000";

function createFixture({
  archived = false,
  categoryArchived = false,
  failOnWrite = Number.MAX_SAFE_INTEGER,
} = {}) {
  const stores = {
    calls: [],
    rollback: 0,
    commit: 0,
    categories: [
      {
        id: 1,
        archived_at: categoryArchived ? utc : null,
      },
    ],
    equipment: [
      {
        id: 7,
        category_id: 1,
        archived_at: archived ? utc : null,
      },
    ],
    templates: [
      {
        id: 1,
        category_id: 1,
        name: "Power",
        value_type: "number",
        unit: "kW",
        required: 1,
        display_order: 2,
      },
      {
        id: 2,
        category_id: 1,
        name: "Fuel",
        value_type: "text",
        unit: null,
        required: 0,
        display_order: 4,
      },
      {
        id: 3,
        category_id: 1,
        name: "Service Date",
        value_type: "date",
        unit: null,
        required: 0,
        display_order: 6,
      },
      {
        id: 4,
        category_id: 2,
        name: "Foreign",
        value_type: "boolean",
        unit: null,
        required: 0,
        display_order: 0,
      },
    ],
    specifications: [],
    nextSpecificationId: 30,
  };
  const connection = { stores };
  let writes = 0;

  function guardWrite() {
    writes += 1;
    if (writes > failOnWrite) {
      const error = new Error("injected write failure");
      error.code = "ER_LOCK_DEADLOCK";
      throw error;
    }
  }

  function copy(row) {
    return row ? { ...row } : null;
  }

  const equipmentRepository = {
    async findById(id, activeConnection = null) {
      if (activeConnection) assert.equal(activeConnection, connection);
      stores.calls.push("equipment.findById");
      return copy(stores.equipment.find((item) => item.id === id));
    },
    async findForUpdate(id, activeConnection) {
      assert.equal(activeConnection, connection);
      stores.calls.push("equipment.findForUpdate");
      return copy(stores.equipment.find((item) => item.id === id));
    },
  };

  const categoriesRepository = {
    async findForUpdate(id, activeConnection) {
      assert.equal(activeConnection, connection);
      stores.calls.push("category.findForUpdate");
      return copy(stores.categories.find((item) => item.id === id));
    },
  };

  const templatesRepository = {
    async findByCategory(categoryId, activeConnection = null) {
      if (activeConnection) assert.equal(activeConnection, connection);
      stores.calls.push("template.findByCategory");
      return stores.templates
        .filter((item) => item.category_id === categoryId)
        .map(copy);
    },
    async findForUpdateByCategory(categoryId, activeConnection) {
      assert.equal(activeConnection, connection);
      stores.calls.push("template.findForUpdateByCategory");
      return stores.templates
        .filter((item) => item.category_id === categoryId)
        .map(copy);
    },
    async nameExists(
      categoryId,
      name,
      { exceptId = null, connection: activeConnection } = {},
    ) {
      if (activeConnection) assert.equal(activeConnection, connection);
      stores.calls.push("template.nameExists");
      return stores.templates.some(
        (item) =>
          item.category_id === categoryId &&
          item.name.toLowerCase() === name.toLowerCase() &&
          item.id !== exceptId,
      );
    },
  };

  const specificationsRepository = {
    async findByEquipment(equipmentId, activeConnection = null) {
      if (activeConnection) assert.equal(activeConnection, connection);
      stores.calls.push("specification.findByEquipment");
      return stores.specifications
        .filter((item) => item.equipment_id === equipmentId)
        .sort((a, b) => a.display_order - b.display_order || a.id - b.id)
        .map(copy);
    },
    async findForUpdateByEquipment(equipmentId, activeConnection) {
      assert.equal(activeConnection, connection);
      stores.calls.push("specification.findForUpdateByEquipment");
      return stores.specifications
        .filter((item) => item.equipment_id === equipmentId)
        .sort((a, b) => a.id - b.id)
        .map(copy);
    },
    async countByEquipment(equipmentId, activeConnection = null) {
      if (activeConnection) assert.equal(activeConnection, connection);
      return stores.specifications.filter(
        (item) => item.equipment_id === equipmentId,
      ).length;
    },
    async customNameExists(
      { equipmentId, name, exceptId = null },
      activeConnection = null,
    ) {
      if (activeConnection) assert.equal(activeConnection, connection);
      stores.calls.push("specification.customNameExists");
      return stores.specifications.some(
        (item) =>
          item.equipment_id === equipmentId &&
          item.template_id === null &&
          item.custom_name.toLowerCase() === name.toLowerCase() &&
          item.id !== exceptId,
      );
    },
    async insert(input, activeConnection) {
      assert.equal(activeConnection, connection);
      guardWrite();
      stores.calls.push("specification.insert");
      const id = stores.nextSpecificationId++;
      stores.specifications.push({
        id,
        equipment_id: input.equipmentId,
        template_id: input.templateId,
        value_type: input.valueType,
        value_text: input.valueType === "text" ? input.value : null,
        value_number: input.valueType === "number" ? input.value : null,
        value_boolean:
          input.valueType === "boolean" ? (input.value ? 1 : 0) : null,
        value_date: input.valueType === "date" ? input.value : null,
        custom_name: input.customName ?? null,
        custom_unit: input.customUnit ?? null,
        display_order: input.displayOrder,
        created_at: input.now,
        updated_at: input.now,
      });
      return id;
    },
    async update(input, activeConnection) {
      assert.equal(activeConnection, connection);
      guardWrite();
      stores.calls.push("specification.update");
      const row = stores.specifications.find(
        (item) =>
          item.id === input.id && item.equipment_id === input.equipmentId,
      );
      if (!row) return false;
      Object.assign(row, {
        value_type: input.valueType,
        value_text: input.valueType === "text" ? input.value : null,
        value_number: input.valueType === "number" ? input.value : null,
        value_boolean:
          input.valueType === "boolean" ? (input.value ? 1 : 0) : null,
        value_date: input.valueType === "date" ? input.value : null,
        display_order: input.displayOrder,
        updated_at: input.now,
      });
      if (input.customName !== undefined) {
        row.custom_name = input.customName;
        row.custom_unit = input.customUnit ?? null;
      }
      return true;
    },
    async detach(input, activeConnection) {
      assert.equal(activeConnection, connection);
      guardWrite();
      stores.calls.push("specification.detach");
      const row = stores.specifications.find(
        (item) =>
          item.id === input.id &&
          item.equipment_id === input.equipmentId &&
          item.template_id === input.templateId,
      );
      if (!row) return false;
      row.custom_name = input.name;
      row.custom_unit = input.unit;
      row.template_id = null;
      row.updated_at = input.now;
      return true;
    },
    async remove({ id, equipmentId }, activeConnection) {
      assert.equal(activeConnection, connection);
      guardWrite();
      stores.calls.push("specification.remove");
      const index = stores.specifications.findIndex(
        (item) => item.id === id && item.equipment_id === equipmentId,
      );
      if (index === -1) return false;
      stores.specifications.splice(index, 1);
      return true;
    },
  };

  async function withTransaction(callback) {
    const snapshot = JSON.stringify(stores.specifications);
    try {
      const result = await callback(connection);
      stores.commit += 1;
      return result;
    } catch (error) {
      stores.specifications.splice(
        0,
        stores.specifications.length,
        ...JSON.parse(snapshot),
      );
      stores.rollback += 1;
      throw error;
    }
  }

  const service = createEquipmentSpecificationsService({
    equipmentRepository,
    categoriesRepository,
    templatesRepository,
    specificationsRepository,
    withTransaction,
  });

  return {
    stores,
    connection,
    service,
    specificationsRepository,
    expectError(promise, code) {
      return assert.rejects(promise, (error) => {
        assert.ok(error instanceof CatalogueError);
        assert.equal(error.code, code);
        return true;
      });
    },
  };
}

function seedRow(overrides = {}) {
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
    display_order: 2,
    created_at: utc,
    updated_at: utc,
    ...overrides,
  };
}

describe("equipment specifications service", () => {
  it("reads deterministic template-first order and does not block legacy equipment", async () => {
    const fixture = createFixture({ archived: true });
    fixture.stores.specifications.push(
      seedRow({
        id: 22,
        template_id: null,
        value_type: "text",
        value_text: "Tail",
        custom_name: "Zebra",
        custom_unit: "mm",
        display_order: 11,
      }),
      seedRow({
        id: 21,
        template_id: 3,
        value_type: "date",
        value_number: null,
        value_date: "2026-05-01",
        display_order: 6,
      }),
      seedRow({
        id: 20,
        display_order: 2,
      }),
    );

    const rows = await fixture.service.getByEquipment(7);
    assert.deepEqual(
      rows.map((row) => [
        row.id,
        row.display_name,
        row.display_unit,
        row.value_type,
      ]),
      [
        [20, "Power", "kW", "number"],
        [21, "Service Date", null, "date"],
        [22, "Zebra", "mm", "text"],
      ],
    );
    assert.deepEqual(fixture.stores.calls, [
      "equipment.findById",
      "template.findByCategory",
      "specification.findByEquipment",
    ]);
  });

  it("replaces the full set atomically with all four typed values and default ordering", async () => {
    const fixture = createFixture();
    const input = validateSpecificationPut({
      specifications: [
        { name: "Zebra", valueType: "text", unit: "mm", value: "  Tail  " },
        { templateId: 3, value: "2024-02-29" },
        { templateId: 1, value: "-12.5" },
        { name: "Alpha", valueType: "boolean", value: false },
        { templateId: 2, value: "Diesel" },
      ],
    });
    const rows = await fixture.service.replace(7, input, { now });
    assert.equal(fixture.stores.commit, 1);
    assert.equal(fixture.stores.rollback, 0);
    assert.deepEqual(
      rows.map((row) => [
        row.display_name,
        row.template_id,
        row.value_type,
        row.display_order,
        row.display_unit,
      ]),
      [
        ["Power", 1, "number", 2, "kW"],
        ["Fuel", 2, "text", 4, null],
        ["Service Date", 3, "date", 6, null],
        ["Zebra", null, "text", 7, "mm"],
        ["Alpha", null, "boolean", 8, null],
      ],
    );
    assert.equal(rows[0].value_number, "-12.500000");
    assert.equal(rows[1].value_text, "Diesel");
    assert.equal(rows[2].value_date, "2024-02-29");
    assert.equal(rows[3].value_text, "Tail");
    assert.equal(rows[4].value_boolean, 0);
    assert.deepEqual(fixture.stores.calls.slice(0, 4), [
      "equipment.findForUpdate",
      "category.findForUpdate",
      "template.findForUpdateByCategory",
      "specification.findForUpdateByEquipment",
    ]);
  });

  it("deletes omitted rows and preserves identity for retained custom and template-backed rows", async () => {
    const fixture = createFixture();
    fixture.stores.specifications.push(
      seedRow({ id: 20 }),
      seedRow({
        id: 21,
        template_id: null,
        value_type: "text",
        value_text: "Old",
        custom_name: "Alpha",
        display_order: 7,
        created_at: "2026-01-01 00:00:00.000",
      }),
      seedRow({
        id: 22,
        template_id: null,
        value_type: "text",
        value_text: "Omitted",
        custom_name: "Gone",
        display_order: 8,
      }),
    );

    const first = await fixture.service.replace(
      7,
      validateSpecificationPut({
        specifications: [
          { templateId: 1, value: "100" },
          { name: "alpha", valueType: "number", value: "2.5" },
        ],
      }),
      { now },
    );
    assert.deepEqual(
      first.map((row) => row.id),
      [20, 21],
    );
    assert.equal(first[1].created_at, "2026-01-01 00:00:00.000");
    assert.equal(first[1].value_number, "2.500000");
    assert.equal(first[1].display_name, "alpha");
    assert.deepEqual(
      fixture.stores.specifications.map((row) => row.id),
      [20, 21],
    );

    const second = await fixture.service.replace(
      7,
      validateSpecificationPut({
        specifications: [{ templateId: 1, value: "200" }],
      }),
      { now },
    );
    assert.deepEqual(
      second.map((row) => row.id),
      [20],
    );
    assert.equal(second[0].value_number, "200.000000");
    assert.deepEqual(
      fixture.stores.specifications.map((row) => row.id),
      [20],
    );
  });

  it("supports explicit detachment preserving identity, value and display order", async () => {
    const fixture = createFixture();
    fixture.stores.templates[0].required = 0;
    fixture.stores.specifications.push(
      seedRow({
        id: 20,
        display_order: 2,
        created_at: "2026-01-01 00:00:00.000",
      }),
      seedRow({
        id: 21,
        template_id: 2,
        value_type: "text",
        value_text: "Petrol",
        display_order: 4,
      }),
    );

    const rows = await fixture.service.replace(
      7,
      validateSpecificationPut({
        specifications: [
          { specificationId: 20, detach: true },
          { name: "Extra", valueType: "boolean", value: true },
        ],
      }),
      { now },
    );
    assert.deepEqual(
      rows.map((row) => [
        row.id,
        row.display_name,
        row.display_unit,
        row.display_order,
      ]),
      [
        [20, "Power", "kW", 2],
        [30, "Extra", null, 7],
      ],
    );
    const detached = fixture.stores.specifications.find((row) => row.id === 20);
    assert.equal(detached.template_id, null);
    assert.equal(detached.custom_name, "Power");
    assert.equal(detached.custom_unit, "kW");
    assert.equal(detached.value_type, "number");
    assert.equal(detached.value_number, "12500.000000");
    assert.equal(detached.display_order, 2);
    assert.equal(detached.created_at, "2026-01-01 00:00:00.000");
    // Row 21 (omitted template-backed specification) was physically deleted.
    assert.deepEqual(
      fixture.stores.specifications.map((row) => row.id),
      [20, 30],
    );
  });

  it("enforces required templates on writes but not on reads", async () => {
    const fixture = createFixture();
    fixture.stores.templates[1].required = 1;
    fixture.stores.specifications.push(seedRow({ id: 20 }));

    const legacy = await fixture.service.getByEquipment(7);
    assert.equal(legacy.length, 1);
    await fixture.expectError(
      fixture.service.replace(
        7,
        validateSpecificationPut({
          specifications: [{ templateId: 1, value: "100" }],
        }),
        { now },
      ),
      "REQUIRED_SPECIFICATION_MISSING",
    );
    assert.equal(fixture.stores.rollback, 1);
    assert.deepEqual(
      fixture.stores.specifications.map((row) => row.id),
      [20],
    );

    const complete = await fixture.service.replace(
      7,
      validateSpecificationPut({
        specifications: [
          { templateId: 1, value: "100" },
          { templateId: 2, value: "Diesel" },
        ],
      }),
      { now },
    );
    assert.equal(complete.length, 2);
  });

  it("rejects invalid template ownership, duplicate names and invalid detachment", async () => {
    const fixture = createFixture();
    const put = (specifications) =>
      fixture.service.replace(7, validateSpecificationPut({ specifications }), {
        now,
      });

    await fixture.expectError(
      put([
        { templateId: 1, value: "1" },
        { templateId: 4, value: true },
      ]),
      "SPECIFICATION_TEMPLATE_INVALID",
    );
    await assert.rejects(
      put([{ templateId: 1, value: "not-a-number" }]),
      (error) => error instanceof ValidationError,
    );
    await fixture.expectError(
      put([
        { templateId: 1, value: "1" },
        { name: "power", valueType: "text", value: "Conflicts with template" },
      ]),
      "SPECIFICATION_TEMPLATE_NAME_CONFLICT",
    );
    await fixture.expectError(
      put([
        { templateId: 1, value: "1" },
        { name: "Power", valueType: "text", value: "Duplicate" },
      ]),
      "SPECIFICATION_TEMPLATE_NAME_CONFLICT",
    );
    await fixture.expectError(
      put([{ specificationId: 99, detach: true }]),
      "SPECIFICATION_DETACH_INVALID",
    );
    assert.equal(fixture.stores.rollback, 5);
    assert.equal(fixture.stores.specifications.length, 0);

    fixture.stores.templates[0].required = 0;
    fixture.stores.specifications.push(
      seedRow({
        id: 25,
        template_id: null,
        custom_name: "Power",
        value_type: "number",
      }),
      seedRow({ id: 26, display_order: 2 }),
    );
    await fixture.expectError(
      put([
        { specificationId: 26, detach: true },
        { name: "power", valueType: "text", value: "Retained" },
      ]),
      "SPECIFICATION_NAME_CONFLICT",
    );
    assert.equal(fixture.stores.specifications.length, 2);
    await fixture.expectError(
      put([{ specificationId: 25, detach: true }]),
      "SPECIFICATION_DETACH_INVALID",
    );
  });

  it("rejects missing, archived equipment and archived categories", async () => {
    const missing = createFixture();
    await missing.expectError(
      missing.service.replace(
        99,
        validateSpecificationPut({ specifications: [] }),
        {
          now,
        },
      ),
      "NOT_FOUND",
    );
    await missing.expectError(missing.service.getByEquipment(99), "NOT_FOUND");

    const archived = createFixture({ archived: true });
    const empty = validateSpecificationPut({ specifications: [] });
    await archived.expectError(
      archived.service.replace(7, empty, { now }),
      "ARCHIVED_RECORD",
    );
    assert.deepEqual(await archived.service.getByEquipment(7), []);

    const categoryArchived = createFixture({ categoryArchived: true });
    await categoryArchived.expectError(
      categoryArchived.service.replace(7, empty, { now }),
      "CATEGORY_ARCHIVED",
    );
  });

  it("rolls back every write when an injected SQL failure occurs", async () => {
    const fixture = createFixture({ failOnWrite: 2 });
    fixture.stores.specifications.push(
      seedRow({ id: 20 }),
      seedRow({
        id: 21,
        template_id: 2,
        value_type: "text",
        value_text: "Old",
      }),
    );
    const snapshot = JSON.stringify(fixture.stores.specifications);

    await assert.rejects(
      fixture.service.replace(
        7,
        validateSpecificationPut({
          specifications: [
            { templateId: 1, value: "200" },
            { name: "New", valueType: "text", value: "Value" },
          ],
        }),
        { now },
      ),
      (error) => error.code === "ER_LOCK_DEADLOCK",
    );
    assert.equal(fixture.stores.rollback, 1);
    assert.equal(fixture.stores.commit, 0);
    assert.equal(JSON.stringify(fixture.stores.specifications), snapshot);
  });

  it("maps duplicate-key races to SPECIFICATION_CONFLICT and rolls back", async () => {
    const fixture = createFixture();
    fixture.specificationsRepository.insert = async () => {
      const error = new Error("duplicate");
      error.code = "ER_DUP_ENTRY";
      throw error;
    };
    await fixture.expectError(
      fixture.service.replace(
        7,
        validateSpecificationPut({
          specifications: [{ templateId: 1, value: "200" }],
        }),
        { now },
      ),
      "SPECIFICATION_CONFLICT",
    );
    assert.equal(fixture.stores.rollback, 1);
  });
});
