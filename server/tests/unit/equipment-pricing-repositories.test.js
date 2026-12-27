import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { createEquipmentPricingRepository } from "../../src/repositories/equipment-pricing.js";

function createConnection(
  rows = [],
  result = { affectedRows: 1, insertId: 9 },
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

describe("equipment pricing repository SQL", () => {
  it("reads active/all rows with parameterized SQL and period order", async () => {
    const connection = createConnection([[{ id: 1 }]]);
    const repo = createEquipmentPricingRepository({
      options: { connection },
    });

    assert.deepEqual(await repo.findByEquipment(4), [{ id: 1 }]);
    assert.match(connection.calls[0].sql, /FROM equipment_pricing/);
    assert.match(connection.calls[0].sql, /WHERE equipment_id = \?/);
    assert.match(connection.calls[0].sql, /ORDER BY FIELD\(period,/);
    assert.deepEqual(connection.calls[0].params, [4]);
  });

  it("locks pricing rows in ascending ID order on one transaction connection", async () => {
    const connection = createConnection([[]]);
    const repo = createEquipmentPricingRepository({
      options: { connection },
    });

    assert.deepEqual(await repo.findForUpdateByEquipment(4, connection), []);
    assert.match(connection.calls[0].sql, /ORDER BY id ASC/);
    assert.match(connection.calls[0].sql, /FOR UPDATE/);
    assert.deepEqual(connection.calls[0].params, [4]);
    await assert.rejects(repo.findForUpdateByEquipment(4, null));
  });

  it("updates, reactivates, deactivates and inserts with exact decimal strings", async () => {
    const connection = createConnection();
    const repo = createEquipmentPricingRepository({
      options: { connection },
    });

    assert.equal(
      await repo.activateOrUpdate(
        { id: 2, equipmentId: 4, amount: "1500.50", active: 1, now },
        connection,
      ),
      true,
    );
    assert.deepEqual(connection.calls[0].params, ["1500.50", 1, utc, 2, 4]);
    assert.equal(typeof connection.calls[0].params[0], "string");
    assert.match(
      connection.calls[0].sql,
      /SET amount = \?, active = \?, updated_at = \?/,
    );
    assert.match(
      connection.calls[0].sql,
      /WHERE id = \?\s+AND equipment_id = \?/,
    );

    assert.equal(
      await repo.deactivate({ id: 2, equipmentId: 4, now }, connection),
      true,
    );
    assert.deepEqual(connection.calls[1].params, [utc, 2, 4]);
    assert.match(connection.calls[1].sql, /AND active = 1/);

    assert.equal(
      await repo.deactivateAll({ equipmentId: 4, now }, connection),
      1,
    );
    assert.deepEqual(connection.calls[2].params, [utc, 4]);
    assert.match(connection.calls[2].sql, /SET active = 0, updated_at = \?/);

    assert.equal(
      await repo.insert(
        { equipmentId: 4, period: "daily", amount: "7500.00", now },
        connection,
      ),
      9,
    );
    assert.deepEqual(connection.calls[3].params, [
      4,
      "daily",
      "7500.00",
      utc,
      utc,
    ]);
    assert.match(connection.calls[3].sql, /VALUES \(\?, \?, \?, 1, \?, \?\)/);
  });

  it("rejects invalid periods, amounts and identifiers before SQL", async () => {
    const connection = createConnection();
    const repo = createEquipmentPricingRepository({
      options: { connection },
    });

    await assert.rejects(
      repo.insert({ equipmentId: 4, period: "yearly", amount: "10.00", now }),
    );
    await assert.rejects(
      repo.insert({ equipmentId: 4, period: "daily", amount: "1.234", now }),
    );
    await assert.rejects(
      repo.insert({ equipmentId: 4, period: "daily", amount: 10, now }),
    );
    await assert.rejects(repo.findByEquipment(0));
    assert.equal(connection.calls.length, 0);
  });
});
