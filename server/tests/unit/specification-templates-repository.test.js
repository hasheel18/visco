import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { createSpecificationTemplatesRepository } from "../../src/repositories/specification-templates.js";

function createConnection(
  rows = [],
  result = { affectedRows: 1, insertId: 7 },
) {
  const calls = [];
  let queue = [...rows];
  return {
    calls,
    setRows(next) {
      queue = [...next];
    },
    async query(sql, params) {
      calls.push({ sql, params });
      const next = queue.shift();
      if (next instanceof Error) {
        throw next;
      }
      return [next ?? result, []];
    },
  };
}

const now = new Date("2026-12-27T10:20:30.123Z");
const utc = "2026-12-27 10:20:30.123";

describe("specification templates repository SQL", () => {
  it("reads by ID and category with parameterized SQL and display order", async () => {
    const connection = createConnection([[{ id: 3 }], [{ id: 1 }]]);
    const repo = createSpecificationTemplatesRepository({
      options: { connection },
    });

    assert.deepEqual(await repo.findById(3), { id: 3 });
    assert.deepEqual(await repo.findByCategory(4), [{ id: 1 }]);
    assert.match(connection.calls[0].sql, /FROM specification_templates/);
    assert.match(connection.calls[0].sql, /WHERE id = \?/);
    assert.deepEqual(connection.calls[0].params, [3]);
    assert.match(connection.calls[1].sql, /WHERE category_id = \?/);
    assert.match(connection.calls[1].sql, /ORDER BY display_order ASC, id ASC/);
    assert.deepEqual(connection.calls[1].params, [4]);
  });

  it("locks template rows in ascending ID order on one connection", async () => {
    const connection = createConnection([[{ id: 3 }], [{ id: 1 }]]);
    const repo = createSpecificationTemplatesRepository({
      options: { connection },
    });

    assert.deepEqual(await repo.findForUpdate(3, connection), { id: 3 });
    assert.deepEqual(await repo.findForUpdateByCategory(4, connection), [
      { id: 1 },
    ]);
    assert.match(connection.calls[0].sql, /FOR UPDATE/);
    assert.deepEqual(connection.calls[0].params, [3]);
    assert.match(connection.calls[1].sql, /ORDER BY id ASC/);
    assert.match(connection.calls[1].sql, /FOR UPDATE/);
    assert.deepEqual(connection.calls[1].params, [4]);
    await assert.rejects(repo.findForUpdate(3, null));
    await assert.rejects(repo.findForUpdateByCategory(4, null));
  });

  it("checks uniqueness, max display order and linked row counts", async () => {
    const connection = createConnection([
      [{ present: 1 }],
      [{ max_order: 4 }],
      [{ total: 2 }],
      [{ total: 3 }],
    ]);
    const repo = createSpecificationTemplatesRepository({
      options: { connection },
    });

    assert.equal(
      await repo.nameExists(4, "Power", { exceptId: 8, connection }),
      true,
    );
    assert.equal(await repo.maxDisplayOrder(4), 4);
    assert.equal(await repo.countByCategory(4), 2);
    assert.equal(await repo.countByTemplate(8), 3);
    assert.deepEqual(connection.calls[0].params, [4, "Power", 8]);
    assert.match(connection.calls[0].sql, /id <> \?/);
    assert.match(connection.calls[1].sql, /MAX\(display_order\)/);
    assert.match(connection.calls[2].sql, /FROM specification_templates/);
    assert.match(connection.calls[3].sql, /FROM equipment_specifications/);
    assert.match(connection.calls[3].sql, /WHERE template_id = \?/);
  });

  it("locks and detaches linked specifications with custom name/unit copying", async () => {
    const connection = createConnection([[{ id: 11 }]]);
    const repo = createSpecificationTemplatesRepository({
      options: { connection },
    });

    assert.deepEqual(
      await repo.findSpecificationsForUpdateByTemplate(8, connection),
      [{ id: 11 }],
    );
    assert.match(connection.calls[0].sql, /FROM equipment_specifications/);
    assert.match(connection.calls[0].sql, /ORDER BY id ASC/);
    assert.match(connection.calls[0].sql, /FOR UPDATE/);
    assert.deepEqual(connection.calls[0].params, [8]);

    assert.equal(
      await repo.detachSpecificationsByTemplate(
        { templateId: 8, name: "Power", unit: "kW", now },
        connection,
      ),
      1,
    );
    assert.match(
      connection.calls[1].sql,
      /SET custom_name = \?, custom_unit = \?, template_id = NULL/,
    );
    assert.deepEqual(connection.calls[1].params, ["Power", "kW", utc, 8]);
    await assert.rejects(repo.findSpecificationsForUpdateByTemplate(8, null));
    await assert.rejects(
      repo.detachSpecificationsByTemplate(
        { templateId: 8, name: "Power", unit: null, now },
        null,
      ),
    );
  });

  it("inserts, updates, reorders and deletes with UTC bindings and guards", async () => {
    const connection = createConnection();
    const repo = createSpecificationTemplatesRepository({
      options: { connection },
    });

    assert.equal(
      await repo.insert(
        {
          categoryId: 4,
          name: "Power",
          valueType: "number",
          unit: "kW",
          required: true,
          displayOrder: 2,
          now,
        },
        connection,
      ),
      7,
    );
    assert.deepEqual(connection.calls[0].params, [
      4,
      "Power",
      "number",
      "kW",
      1,
      2,
      utc,
      utc,
    ]);

    assert.equal(
      await repo.update(
        { id: 7, categoryId: 4, unit: null, required: true, now },
        connection,
      ),
      true,
    );
    assert.match(
      connection.calls[1].sql,
      /SET unit = \?, required = \?, updated_at = \?/,
    );
    assert.match(
      connection.calls[1].sql,
      /WHERE id = \?\s+AND category_id = \?/,
    );
    assert.deepEqual(connection.calls[1].params, [null, 1, utc, 7, 4]);

    assert.equal(
      await repo.setDisplayOrder(
        { id: 7, categoryId: 4, displayOrder: 0, now },
        connection,
      ),
      true,
    );
    assert.deepEqual(connection.calls[2].params, [0, utc, 7, 4]);

    assert.equal(await repo.remove({ id: 7, categoryId: 4 }, connection), true);
    assert.match(
      connection.calls[3].sql,
      /DELETE FROM specification_templates/,
    );
    assert.deepEqual(connection.calls[3].params, [7, 4]);
  });

  it("rejects invalid identifiers, types and values before SQL", async () => {
    const connection = createConnection();
    const repo = createSpecificationTemplatesRepository({
      options: { connection },
    });

    await assert.rejects(repo.findById(0));
    await assert.rejects(
      repo.insert({
        categoryId: 4,
        name: "Power",
        valueType: "integer",
        displayOrder: 0,
        now,
      }),
    );
    await assert.rejects(
      repo.insert({
        categoryId: 4,
        name: "Power",
        valueType: "number",
        unit: "x".repeat(51),
        displayOrder: 0,
        now,
      }),
    );
    await assert.rejects(
      repo.insert({
        categoryId: 4,
        name: "Power",
        valueType: "number",
        displayOrder: 4294967296,
        now,
      }),
    );
    assert.equal(connection.calls.length, 0);
  });
});
