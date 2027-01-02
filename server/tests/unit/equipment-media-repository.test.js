import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { createEquipmentImagesRepository } from "../../src/repositories/equipment-images.js";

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
      return [next ?? { affectedRows: 1, insertId: 21 }, []];
    },
  };
}

const now = new Date("2026-12-27T10:20:30.123Z");
const utc = "2026-12-27 10:20:30.123";

describe("equipment images repository SQL", () => {
  it("reads public image fields in deterministic display order", async () => {
    const connection = createConnection([[{ id: 5 }]]);
    const repo = createEquipmentImagesRepository({
      options: { connection },
    });

    assert.deepEqual(await repo.findByEquipment(7), [{ id: 5 }]);
    assert.match(connection.calls[0].sql, /FROM equipment_images/);
    assert.match(connection.calls[0].sql, /ORDER BY display_order ASC, id ASC/);
    assert.deepEqual(connection.calls[0].params, [7]);
  });

  it("locks image rows in ascending ID order and counts scoped rows", async () => {
    const connection = createConnection([[{ id: 5 }], [{ total: 2 }]]);
    const repo = createEquipmentImagesRepository({
      options: { connection },
    });

    assert.deepEqual(await repo.findForUpdateByEquipment(7, connection), [
      { id: 5 },
    ]);
    assert.match(connection.calls[0].sql, /ORDER BY id ASC/);
    assert.match(connection.calls[0].sql, /FOR UPDATE/);
    assert.deepEqual(connection.calls[0].params, [7]);

    assert.equal(await repo.countByEquipment(7, connection), 2);
    assert.match(connection.calls[1].sql, /COUNT\(\*\) AS total/);
    await assert.rejects(repo.findForUpdateByEquipment(7, null));
  });

  it("inserts parameterized image rows with UTC timestamps", async () => {
    const connection = createConnection();
    const repo = createEquipmentImagesRepository({
      options: { connection },
    });

    assert.equal(
      await repo.insert(
        {
          equipmentId: 7,
          publicUrl: "https://res.cloudinary.com/demo/image/upload/a.jpg",
          providerPublicId: "visco/equipment/a",
          displayOrder: 2,
          now,
        },
        connection,
      ),
      21,
    );
    assert.match(connection.calls[0].sql, /INSERT INTO equipment_images/);
    assert.deepEqual(connection.calls[0].params, [
      7,
      "https://res.cloudinary.com/demo/image/upload/a.jpg",
      "visco/equipment/a",
      2,
      utc,
      utc,
    ]);
  });

  it("updates orders and removes rows with scoped guards", async () => {
    const connection = createConnection([
      { affectedRows: 1 },
      { affectedRows: 1 },
      { affectedRows: 1 },
    ]);
    const repo = createEquipmentImagesRepository({
      options: { connection },
    });

    assert.equal(
      await repo.updateOrders(
        {
          equipmentId: 7,
          orders: [
            { id: 9, displayOrder: 0 },
            { id: 8, displayOrder: 1 },
          ],
          now,
        },
        connection,
      ),
      true,
    );
    assert.match(
      connection.calls[0].sql,
      /display_order = \?, updated_at = \?/,
    );
    assert.deepEqual(connection.calls[0].params, [0, utc, 9, 7]);
    assert.deepEqual(connection.calls[1].params, [1, utc, 8, 7]);

    assert.equal(
      await repo.remove({ id: 8, equipmentId: 7 }, connection),
      true,
    );
    assert.match(connection.calls[2].sql, /DELETE FROM equipment_images/);
    assert.match(
      connection.calls[2].sql,
      /WHERE id = \?\s+AND equipment_id = \?/,
    );
    assert.deepEqual(connection.calls[2].params, [8, 7]);

    await assert.rejects(repo.findByEquipment(0));
    await assert.rejects(
      repo.insert({
        equipmentId: 7,
        publicUrl: "https://res.cloudinary.com/demo/image/upload/a.jpg",
        providerPublicId: "visco/equipment/a",
        displayOrder: -1,
        now,
      }),
    );
  });
});
