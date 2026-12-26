import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  createCategoriesRepository,
  toUtcString,
} from "../../src/repositories/categories.js";
import { createEquipmentRepository } from "../../src/repositories/equipment.js";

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

describe("categories repository SQL", () => {
  it("reads single rows with parameterized SQL and FOR UPDATE locking", async () => {
    const connection = createConnection([[{ id: 3 }], [{ id: 4 }]]);
    const repo = createCategoriesRepository({ options: { connection } });

    assert.deepEqual(await repo.findById(3), { id: 3 });
    assert.deepEqual(await repo.findForUpdate(4, connection), { id: 4 });
    assert.match(connection.calls[0].sql, /WHERE id = \?/);
    assert.match(connection.calls[1].sql, /FOR UPDATE/);
    assert.deepEqual(connection.calls[1].params, [4]);
  });

  it("filters active/all listings and parent scopes safely", async () => {
    const connection = createConnection([[], [], []]);
    const repo = createCategoriesRepository({ options: { connection } });

    await repo.findMany();
    await repo.findMany({ includeArchived: true, parentId: 2 });
    await repo.listActiveIds(null, connection);

    assert.match(connection.calls[0].sql, /archived_at IS NULL/);
    assert.equal(connection.calls[0].params.length, 0);
    assert.doesNotMatch(connection.calls[1].sql, /archived_at IS NULL/);
    assert.match(connection.calls[1].sql, /parent_id = \?/);
    assert.deepEqual(connection.calls[1].params, [2]);
    assert.match(connection.calls[2].sql, /parent_id IS NULL/);
  });

  it("checks slug uniqueness and referenced active rows", async () => {
    const connection = createConnection([
      [{ present: 1 }],
      [{ total: 2 }],
      [{ total: 3 }],
    ]);
    const repo = createCategoriesRepository({ options: { connection } });

    assert.equal(await repo.slugExists("lights", { exceptId: 5 }), true);
    assert.equal(await repo.countActiveChildren(5), 2);
    assert.equal(await repo.countActiveEquipment(5), 3);

    assert.deepEqual(connection.calls[0].params, ["lights", 5]);
    assert.match(connection.calls[0].sql, /id <> \?/);
    assert.match(connection.calls[1].sql, /FROM categories/);
    assert.match(connection.calls[1].sql, /archived_at IS NULL/);
    assert.match(connection.calls[2].sql, /FROM equipment/);
  });

  it("inserts, partially updates and archives with UTC bindings and guards", async () => {
    const connection = createConnection();
    const repo = createCategoriesRepository({ options: { connection } });

    assert.equal(
      await repo.insert({
        parentId: null,
        name: "Lights",
        slug: "lights",
        displayOrder: 0,
        now,
      }),
      7,
    );
    await repo.update({ id: 7, name: "New", now }, connection);
    await repo.setDisplayOrder({ id: 7, displayOrder: 2, now }, connection);
    assert.equal(await repo.archive({ id: 7, now }, connection), true);

    assert.deepEqual(connection.calls[0].params, [
      null,
      "Lights",
      "lights",
      null,
      0,
      utc,
      utc,
    ]);
    assert.match(connection.calls[1].sql, /SET name = \?, updated_at = \?/);
    assert.match(
      connection.calls[1].sql,
      /WHERE id = \?\s+AND archived_at IS NULL/,
    );
    assert.deepEqual(connection.calls[1].params, ["New", utc, 7]);
    assert.deepEqual(connection.calls[2].params, [2, utc, 7]);
    assert.deepEqual(connection.calls[3].params, [utc, utc, 7]);
    assert.match(connection.calls[3].sql, /archived_at IS NULL/);
    assert.equal(toUtcString(now), utc);
  });
});

describe("equipment repository SQL", () => {
  it("excludes archived rows in public slug reads", async () => {
    const connection = createConnection([[{ id: 9 }], []]);
    const repo = createEquipmentRepository({ options: { connection } });

    assert.deepEqual(await repo.findPublicBySlug("spot-light"), { id: 9 });
    assert.equal(await repo.findPublicBySlug("archived-light"), null);
    assert.match(
      connection.calls[0].sql,
      /WHERE slug = \?\s+AND archived_at IS NULL/,
    );
    assert.deepEqual(connection.calls[0].params, ["spot-light"]);
  });

  it("builds parameterized filters, escaped LIKE and pagination", async () => {
    const connection = createConnection([[{ total: 12 }], [{ id: 1 }]]);
    const repo = createEquipmentRepository({ options: { connection } });

    const result = await repo.findPage({
      includeArchived: false,
      categoryId: 4,
      q: "50%_off\\",
      page: 3,
      pageSize: 10,
    });

    assert.deepEqual(result, { items: [{ id: 1 }], total: 12 });
    assert.match(connection.calls[0].sql, /category_id = \?/);
    assert.match(connection.calls[0].sql, /LIKE \? ESCAPE/);
    assert.deepEqual(connection.calls[1].params, [
      4,
      "%50\\%\\_off\\\\%",
      "%50\\%\\_off\\\\%",
      "%50\\%\\_off\\\\%",
      10,
      20,
    ]);
    assert.match(connection.calls[1].sql, /LIMIT \? OFFSET \?/);
    assert.match(connection.calls[1].sql, /ORDER BY created_at DESC, id DESC/);
  });

  it("inserts, partially updates and archives with UTC bindings and guards", async () => {
    const connection = createConnection([[{ present: 1 }]]);
    const repo = createEquipmentRepository({ options: { connection } });

    assert.equal(await repo.slugExists("spot-light", { exceptId: 3 }), true);
    assert.equal(
      await repo.insert(
        {
          categoryId: 2,
          name: "Spot Light",
          slug: "spot-light",
          trackingMode: "individual",
          pricingMode: "rates",
          now,
        },
        connection,
      ),
      7,
    );
    await repo.update({ id: 7, pricingMode: "inquiry_only", now }, connection);
    assert.equal(await repo.archive({ id: 7, now }, connection), true);

    assert.deepEqual(connection.calls[0].params, ["spot-light", 3]);
    assert.deepEqual(connection.calls[1].params, [
      2,
      "Spot Light",
      "spot-light",
      null,
      "individual",
      "rates",
      utc,
      utc,
    ]);
    assert.match(
      connection.calls[2].sql,
      /SET pricing_mode = \?, updated_at = \?/,
    );
    assert.match(
      connection.calls[2].sql,
      /WHERE id = \?\s+AND archived_at IS NULL/,
    );
    assert.deepEqual(connection.calls[2].params, ["inquiry_only", utc, 7]);
    assert.deepEqual(connection.calls[3].params, [utc, utc, 7]);
  });
});
