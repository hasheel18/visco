import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { createEquipmentSpecificationsRepository } from "../../src/repositories/equipment-specifications.js";

function createConnection(responses = []) {
  const calls = [];
  let queue = [...responses];
  return {
    calls,
    setResponses(next) {
      queue = [...next];
    },
    async query(sql, params) {
      calls.push({ sql, params });
      const next = queue.shift();
      if (next instanceof Error) {
        throw next;
      }
      return [next ?? { affectedRows: 1, insertId: 7 }, []];
    },
  };
}

const now = new Date("2026-12-27T10:20:30.123Z");
const utc = "2026-12-27 10:20:30.123";

describe("equipment specifications repository SQL", () => {
  it("reads safe typed values with DATE_FORMAT and deterministic order", async () => {
    const connection = createConnection([[{ id: 11 }]]);
    const repo = createEquipmentSpecificationsRepository({
      options: { connection },
    });

    assert.deepEqual(await repo.findByEquipment(7), [{ id: 11 }]);
    assert.match(connection.calls[0].sql, /FROM equipment_specifications/);
    assert.match(
      connection.calls[0].sql,
      /DATE_FORMAT\(value_date, '%Y-%m-%d'\) AS value_date/,
    );
    assert.match(connection.calls[0].sql, /ORDER BY display_order ASC, id ASC/);
    assert.deepEqual(connection.calls[0].params, [7]);
  });

  it("locks equipment specification rows in ascending ID order on one transaction", async () => {
    const connection = createConnection([[{ id: 11 }], [{ total: 2 }]]);
    const repo = createEquipmentSpecificationsRepository({
      options: { connection },
    });

    assert.deepEqual(await repo.findForUpdateByEquipment(7, connection), [
      { id: 11 },
    ]);
    assert.match(connection.calls[0].sql, /WHERE equipment_id = \?/);
    assert.match(connection.calls[0].sql, /ORDER BY id ASC/);
    assert.match(connection.calls[0].sql, /FOR UPDATE/);
    assert.deepEqual(connection.calls[0].params, [7]);

    assert.equal(await repo.countByEquipment(7, connection), 2);
    assert.match(connection.calls[1].sql, /COUNT\(\*\) AS total/);
    assert.deepEqual(connection.calls[1].params, [7]);

    await assert.rejects(repo.findForUpdateByEquipment(7, null));
  });

  it("checks case-insensitive custom-name uniqueness scoped to equipment", async () => {
    const connection = createConnection([[{ present: 1 }], [{ present: 1 }]]);
    const repo = createEquipmentSpecificationsRepository({
      options: { connection },
    });

    assert.equal(
      await repo.customNameExists(
        { equipmentId: 7, name: "Power", exceptId: 3 },
        connection,
      ),
      true,
    );
    assert.match(connection.calls[0].sql, /template_id IS NULL/);
    assert.match(connection.calls[0].sql, /LOWER\(custom_name\) = LOWER\(\?\)/);
    assert.match(connection.calls[0].sql, /id <> \?/);
    assert.deepEqual(connection.calls[0].params, [7, "Power", 3]);

    assert.equal(
      await repo.customNameExists({ equipmentId: 7, name: "Power" }),
      true,
    );
    assert.doesNotMatch(connection.calls[1].sql, /id <> \?/);
    assert.deepEqual(connection.calls[1].params, [7, "Power"]);
  });

  it("inserts all four typed values with exact decimal and date strings", async () => {
    const connection = createConnection();
    const repo = createEquipmentSpecificationsRepository({
      options: { connection },
    });

    assert.equal(
      await repo.insert(
        {
          equipmentId: 7,
          templateId: 2,
          valueType: "text",
          value: "  Example ",
          displayOrder: 4,
          now,
        },
        connection,
      ),
      7,
    );
    assert.match(
      connection.calls[0].sql,
      /INSERT INTO equipment_specifications/,
    );
    assert.deepEqual(connection.calls[0].params, [
      7,
      2,
      "text",
      "  Example ",
      null,
      null,
      null,
      null,
      null,
      4,
      utc,
      utc,
    ]);

    await repo.insert(
      {
        equipmentId: 7,
        valueType: "number",
        value: "-12.5",
        customName: "Power",
        customUnit: "kW",
        displayOrder: 11,
        now,
      },
      connection,
    );
    assert.deepEqual(connection.calls[1].params, [
      7,
      null,
      "number",
      null,
      "-12.500000",
      null,
      null,
      "Power",
      "kW",
      11,
      utc,
      utc,
    ]);

    await repo.insert(
      {
        equipmentId: 7,
        valueType: "boolean",
        value: true,
        displayOrder: 12,
        now,
      },
      connection,
    );
    assert.equal(connection.calls[2].params[5], 1);

    await repo.insert(
      {
        equipmentId: 7,
        valueType: "date",
        value: "2026-02-28",
        displayOrder: 13,
        now,
      },
      connection,
    );
    assert.equal(connection.calls[3].params[6], "2026-02-28");
  });

  it("updates template-backed and custom rows with scoped guards", async () => {
    const connection = createConnection([
      { affectedRows: 1 },
      { affectedRows: 1 },
    ]);
    const repo = createEquipmentSpecificationsRepository({
      options: { connection },
    });

    assert.equal(
      await repo.update(
        {
          id: 11,
          equipmentId: 7,
          valueType: "number",
          value: "3.25",
          displayOrder: 2,
          now,
        },
        connection,
      ),
      true,
    );
    assert.match(connection.calls[0].sql, /UPDATE equipment_specifications/);
    assert.doesNotMatch(connection.calls[0].sql, /custom_name/);
    assert.match(
      connection.calls[0].sql,
      /WHERE id = \?\s+AND equipment_id = \?/,
    );
    assert.deepEqual(connection.calls[0].params, [
      "number",
      null,
      "3.250000",
      null,
      null,
      2,
      utc,
      11,
      7,
    ]);

    assert.equal(
      await repo.update(
        {
          id: 12,
          equipmentId: 7,
          valueType: "text",
          value: "Updated",
          customName: "Custom",
          customUnit: null,
          displayOrder: 11,
          now,
        },
        connection,
      ),
      true,
    );
    assert.match(connection.calls[1].sql, /custom_name = \?, custom_unit = \?/);
    assert.deepEqual(connection.calls[1].params.slice(-4), [
      "Custom",
      null,
      12,
      7,
    ]);
  });

  it("detaches specification rows preserving typed values and display order", async () => {
    const connection = createConnection([
      { affectedRows: 1 },
      { affectedRows: 1 },
    ]);
    const repo = createEquipmentSpecificationsRepository({
      options: { connection },
    });

    assert.equal(
      await repo.detach(
        {
          id: 11,
          equipmentId: 7,
          templateId: 2,
          name: "Power",
          unit: "kW",
          now,
        },
        connection,
      ),
      true,
    );
    assert.match(
      connection.calls[0].sql,
      /SET custom_name = \?, custom_unit = \?, template_id = NULL/,
    );
    assert.doesNotMatch(connection.calls[0].sql, /value_type =/);
    assert.match(connection.calls[0].sql, /AND template_id = \?/);
    assert.deepEqual(connection.calls[0].params, [
      "Power",
      "kW",
      utc,
      11,
      7,
      2,
    ]);
    await assert.rejects(
      repo.detach(
        {
          id: 11,
          equipmentId: 7,
          templateId: 2,
          name: "Power",
          unit: null,
          now,
        },
        null,
      ),
    );

    assert.equal(
      await repo.remove({ id: 12, equipmentId: 7 }, connection),
      true,
    );
    assert.match(
      connection.calls[1].sql,
      /DELETE FROM equipment_specifications/,
    );
    assert.deepEqual(connection.calls[1].params, [12, 7]);
  });

  it("rejects invalid inputs before issuing SQL", async () => {
    const connection = createConnection();
    const repo = createEquipmentSpecificationsRepository({
      options: { connection },
    });

    await assert.rejects(repo.findByEquipment(0));
    await assert.rejects(
      repo.insert({
        equipmentId: 7,
        valueType: "number",
        value: 12.5,
        displayOrder: 0,
        now,
      }),
    );
    await assert.rejects(
      repo.insert({
        equipmentId: 7,
        valueType: "date",
        value: "2026-02-30",
        displayOrder: 0,
        now,
      }),
    );
    await assert.rejects(repo.customNameExists({ equipmentId: 7, name: "" }));
    assert.equal(connection.calls.length, 0);
  });
});
