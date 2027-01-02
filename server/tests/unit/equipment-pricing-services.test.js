import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { createEquipmentPricingService } from "../../src/services/equipment-pricing-service.js";
import { createEquipmentService } from "../../src/services/equipment-service.js";
import { CatalogueError } from "../../src/services/catalogue-errors.js";
import { validateRatesArray } from "../../src/validators/equipment-pricing.js";

const now = new Date("2026-12-27T12:00:00.000Z");

function createFixture({
  pricingMode = "rates",
  archived = false,
  failOnWrite = Number.MAX_SAFE_INTEGER,
} = {}) {
  const stores = {
    calls: [],
    equipment: [
      {
        id: 7,
        category_id: 1,
        name: "Spot Light",
        slug: "spot-light",
        description: null,
        tracking_mode: "individual",
        pricing_mode: pricingMode,
        featured_order: null,
        archived_at: archived ? "2026-12-27 11:00:00.000000" : null,
        created_at: "2026-12-27 10:00:00.000000",
        updated_at: "2026-12-27 10:00:00.000000",
      },
    ],
    equipmentPricing: [],
    specifications: [],
    nextPricingId: 1,
    rollback: 0,
    commit: 0,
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

  const equipmentRepository = {
    async findById(id) {
      stores.calls.push("equipment.findById");
      const row = stores.equipment.find((item) => item.id === id);
      return row ? { ...row } : null;
    },
    async findForUpdate(id, connection) {
      assert.equal(connection, stores);
      stores.calls.push("equipment.findForUpdate");
      return this.findById(id);
    },
    async slugExists(slug, { exceptId = null } = {}) {
      return stores.equipment.some(
        (row) => row.slug === slug && row.id !== exceptId,
      );
    },
    async insert(input) {
      const id = stores.equipment.length + 1;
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
      guardWrite();
      stores.calls.push("equipment.update");
      const row = stores.equipment.find((item) => item.id === id);
      Object.assign(row, {
        category_id: patch.categoryId ?? row.category_id,
        name: patch.name ?? row.name,
        slug: patch.slug ?? row.slug,
        description:
          patch.description !== undefined ? patch.description : row.description,
        tracking_mode: patch.trackingMode ?? row.tracking_mode,
        pricing_mode: patch.pricingMode ?? row.pricing_mode,
        archived_at: row.archived_at,
        updated_at: patch.now,
      });
    },
    async archive({ id, now: at }) {
      guardWrite();
      const row = stores.equipment.find((item) => item.id === id);
      row.archived_at = at;
      row.updated_at = at;
      return true;
    },
  };

  const categoriesRepository = {
    async findForUpdate() {
      return { id: 1, archived_at: null, parent_id: null };
    },
  };

  const pricingRepository = {
    async findByEquipment(equipmentId) {
      stores.calls.push("pricing.findByEquipment");
      return stores.equipmentPricing
        .filter((row) => row.equipment_id === equipmentId)
        .map((row) => ({ ...row }));
    },
    async findForUpdateByEquipment(equipmentId, connection) {
      assert.equal(connection, stores);
      stores.calls.push("pricing.findForUpdateByEquipment");
      return stores.equipmentPricing
        .filter((row) => row.equipment_id === equipmentId)
        .sort((a, b) => a.id - b.id)
        .map((row) => ({ ...row }));
    },
    async activateOrUpdate({ id, amount, active = 1, now: at }) {
      guardWrite();
      stores.calls.push(`pricing.activateOrUpdate:${id}`);
      const row = stores.equipmentPricing.find((item) => item.id === id);
      if (!row) return false;
      row.amount = amount;
      row.active = active;
      row.updated_at = at;
      return true;
    },
    async deactivate({ id, now: at }) {
      guardWrite();
      stores.calls.push(`pricing.deactivate:${id}`);
      const row = stores.equipmentPricing.find((item) => item.id === id);
      if (!row || row.active !== 1) return false;
      row.active = 0;
      row.updated_at = at;
      return true;
    },
    async deactivateAll({ equipmentId, now: at }) {
      guardWrite();
      stores.calls.push("pricing.deactivateAll");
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
    async insert({ equipmentId, period, amount, now: at }) {
      guardWrite();
      stores.calls.push(`pricing.insert:${period}`);
      if (
        stores.equipmentPricing.some(
          (row) => row.equipment_id === equipmentId && row.period === period,
        )
      ) {
        const error = new Error("duplicate");
        error.code = "ER_DUP_ENTRY";
        throw error;
      }
      const id = stores.nextPricingId++;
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
  };

  const withTransaction = async (callback) => {
    const snapshot = JSON.stringify({
      equipment: stores.equipment,
      equipmentPricing: stores.equipmentPricing,
    });
    try {
      const result = await callback(stores);
      stores.commit += 1;
      return result;
    } catch (error) {
      const state = JSON.parse(snapshot);
      stores.equipment.splice(0, stores.equipment.length, ...state.equipment);
      stores.equipmentPricing.splice(
        0,
        stores.equipmentPricing.length,
        ...state.equipmentPricing,
      );
      stores.rollback += 1;
      throw error;
    }
  };

  const pricingService = createEquipmentPricingService({
    equipmentRepository,
    pricingRepository,
    withTransaction,
  });
  const equipmentService = createEquipmentService({
    equipmentRepository,
    categoriesRepository,
    pricingRepository,
    specificationsRepository: {
      async countByEquipment(equipmentId, activeConnection) {
        assert.equal(activeConnection, stores);
        return stores.specifications.filter(
          (row) => row.equipment_id === equipmentId,
        ).length;
      },
    },
    withTransaction,
  });

  return {
    stores,
    equipmentRepository,
    pricingRepository,
    pricingService,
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

describe("equipment pricing service", () => {
  it("reads pricing including inactive and archived rows without mutation", async () => {
    const fixture = createFixture({ archived: true });
    fixture.stores.equipmentPricing.push({
      id: 1,
      equipment_id: 7,
      period: "hourly",
      amount: "0.00",
      active: 0,
      created_at: "2026-12-27 10:00:00.000000",
      updated_at: "2026-12-27 10:00:00.000000",
    });
    const result = await fixture.pricingService.getPricing(7);
    assert.equal(result.pricingMode, "rates");
    assert.equal(result.rates.length, 1);
    assert.equal(result.rates[0].active, 0);
    assert.equal(fixture.stores.commit, 0);

    await expectCatalogueError(
      fixture.pricingService.getPricing(99),
      "NOT_FOUND",
    );
    await expectCatalogueError(
      fixture.pricingService.replaceRates(7, {
        rates: validateRatesArray([{ period: "hourly", amount: "10.00" }]),
      }),
      "ARCHIVED_RECORD",
    );
    assert.equal(fixture.stores.rollback, 1);
  });

  it("creates, updates, reactivates and deactivates rate rows without duplicates or deletes", async () => {
    const fixture = createFixture({ pricingMode: "inquiry_only" });
    fixture.stores.equipmentPricing.push(
      {
        id: 1,
        equipment_id: 7,
        period: "hourly",
        amount: "1000.00",
        active: 1,
        created_at: "2026-12-27 10:00:00.000000",
        updated_at: "2026-12-27 10:00:00.000000",
      },
      {
        id: 2,
        equipment_id: 7,
        period: "daily",
        amount: "5000.00",
        active: 0,
        created_at: "2026-12-27 10:00:00.000000",
        updated_at: "2026-12-27 10:00:00.000000",
      },
      {
        id: 3,
        equipment_id: 7,
        period: "weekly",
        amount: "9000.00",
        active: 0,
        created_at: "2026-12-27 10:00:00.000000",
        updated_at: "2026-12-27 10:00:00.000000",
      },
    );

    const result = await fixture.pricingService.replaceRates(
      7,
      {
        rates: validateRatesArray([
          { period: "hourly", amount: "1250.50" },
          { period: "daily", amount: "6000.00" },
          { period: "monthly", amount: "20000.00" },
        ]),
      },
      { now },
    );

    assert.equal(result.pricingMode, "rates");
    assert.equal(fixture.stores.equipment[0].pricing_mode, "rates");
    assert.deepEqual(
      result.rates.map((row) => [row.period, row.amount, row.active]),
      [
        ["hourly", "1250.50", 1],
        ["daily", "6000.00", 1],
        ["weekly", "9000.00", 0],
        ["monthly", "20000.00", 1],
      ],
    );
    assert.equal(fixture.stores.equipmentPricing.length, 4);
    assert.deepEqual(
      fixture.stores.calls
        .filter((call) => call !== "equipment.findById")
        .slice(0, 2),
      ["equipment.findForUpdate", "pricing.findForUpdateByEquipment"],
    );
    assert.deepEqual(
      fixture.stores.calls.filter((call) => call.startsWith("pricing.insert:")),
      ["pricing.insert:monthly"],
    );
    assert.equal(fixture.stores.commit, 1);
  });

  it("rolls back every rate change when a write fails", async () => {
    const fixture = createFixture({ failOnWrite: 2 });
    fixture.stores.equipmentPricing.push(
      {
        id: 1,
        equipment_id: 7,
        period: "hourly",
        amount: "1000.00",
        active: 1,
        created_at: "2026-12-27 10:00:00.000000",
        updated_at: "2026-12-27 10:00:00.000000",
      },
      {
        id: 2,
        equipment_id: 7,
        period: "daily",
        amount: "5000.00",
        active: 1,
        created_at: "2026-12-27 10:00:00.000000",
        updated_at: "2026-12-27 10:00:00.000000",
      },
    );

    await assert.rejects(
      fixture.pricingService.replaceRates(
        7,
        {
          rates: validateRatesArray([
            { period: "hourly", amount: "1250.00" },
            { period: "monthly", amount: "20000.00" },
          ]),
        },
        { now },
      ),
      /injected write failure/,
    );
    assert.equal(fixture.stores.rollback, 1);
    assert.equal(fixture.stores.commit, 0);
    assert.deepEqual(
      fixture.stores.equipmentPricing.map((row) => [
        row.period,
        row.amount,
        row.active,
      ]),
      [
        ["hourly", "1000.00", 1],
        ["daily", "5000.00", 1],
      ],
    );
  });

  it("maps duplicate-key races to PRICING_CONFLICT and rolls back", async () => {
    const fixture = createFixture({ pricingMode: "inquiry_only" });
    // Simulate a racing insert that appears after the locked read.
    fixture.pricingRepository.findForUpdateByEquipment = async () => [];
    fixture.stores.equipmentPricing.push({
      id: 9,
      equipment_id: 7,
      period: "hourly",
      amount: "1000.00",
      active: 1,
      created_at: "2026-12-27 10:00:00.000000",
      updated_at: "2026-12-27 10:00:00.000000",
    });

    await expectCatalogueError(
      fixture.pricingService.replaceRates(7, {
        rates: validateRatesArray([{ period: "hourly", amount: "1500.00" }]),
      }),
      "PRICING_CONFLICT",
    );
    assert.equal(fixture.stores.rollback, 1);
    assert.equal(fixture.stores.equipment[0].pricing_mode, "inquiry_only");
  });

  it("locks equipment before pricing rows and deactivates atomically on mixed PATCH", async () => {
    const fixture = createFixture();
    fixture.stores.equipmentPricing.push(
      {
        id: 1,
        equipment_id: 7,
        period: "hourly",
        amount: "1500.00",
        active: 1,
        created_at: "2026-12-27 10:00:00.000000",
        updated_at: "2026-12-27 10:00:00.000000",
      },
      {
        id: 2,
        equipment_id: 7,
        period: "daily",
        amount: "6000.00",
        active: 1,
        created_at: "2026-12-27 10:00:00.000000",
        updated_at: "2026-12-27 10:00:00.000000",
      },
    );

    const patched = await fixture.equipmentService.patch(
      7,
      {
        name: "Updated Spot",
        trackingMode: "bulk",
        pricingMode: "inquiry_only",
      },
      { now },
    );
    assert.equal(patched.name, "Updated Spot");
    assert.equal(patched.tracking_mode, "bulk");
    assert.equal(patched.pricing_mode, "inquiry_only");
    assert.equal(fixture.stores.equipmentPricing[0].active, 0);
    assert.equal(fixture.stores.equipmentPricing[1].active, 0);
    assert.deepEqual(
      fixture.stores.calls.filter((call) => call !== "equipment.findById"),
      [
        "equipment.findForUpdate",
        "equipment.update",
        "pricing.findForUpdateByEquipment",
        "pricing.deactivateAll",
      ],
    );

    await expectCatalogueError(
      fixture.equipmentService.patch(7, { pricingMode: "rates" }, { now }),
      "PRICING_TRANSITION_INVALID",
    );
    const idempotent = await fixture.equipmentService.patch(
      7,
      { pricingMode: "inquiry_only" },
      { now },
    );
    assert.equal(idempotent.pricing_mode, "inquiry_only");
  });
});
