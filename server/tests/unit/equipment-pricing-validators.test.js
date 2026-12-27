import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  ValidationError,
  validateEquipmentCreate,
  validateEquipmentPatch,
} from "../../src/validators/catalogue.js";
import {
  canonicalizeAmount,
  validatePricingPeriod,
  validatePricingPut,
  validateRatesArray,
} from "../../src/validators/equipment-pricing.js";

function expectValidation(fn) {
  assert.throws(fn, (error) => error instanceof ValidationError);
}

const equipmentBase = {
  categoryId: 1,
  name: "Spot Light",
  trackingMode: "individual",
};

const sampleRates = [
  { period: "monthly", amount: "20000" },
  { period: "hourly", amount: "1500.00" },
];

describe("equipment pricing validators", () => {
  it("canonicalizes exact decimal strings without floating-point conversion", () => {
    assert.equal(canonicalizeAmount("1500"), "1500.00");
    assert.equal(canonicalizeAmount("1500.5"), "1500.50");
    assert.equal(canonicalizeAmount("0000000000.01"), "0.01");
    assert.equal(canonicalizeAmount("9999999999.99"), "9999999999.99");

    for (const invalid of [
      "0",
      "0.00",
      "000.0",
      "-1",
      "-1500.00",
      "1.234",
      "10000000000",
      "10000000000.00",
      "1500.",
      ".50",
      "1e3",
      "+1500.00",
      " 1500.00 ",
      "",
      null,
      undefined,
      1500,
      Number.NaN,
    ]) {
      expectValidation(() => canonicalizeAmount(invalid));
    }
  });

  it("validates periods, rate arrays and distinctness", () => {
    assert.equal(validatePricingPeriod("hourly"), "hourly");
    for (const period of ["yearly", "", null, 1, undefined]) {
      expectValidation(() => validatePricingPeriod(period));
    }

    assert.deepEqual(validateRatesArray(sampleRates), [
      { period: "hourly", amount: "1500.00" },
      { period: "monthly", amount: "20000.00" },
    ]);
    assert.equal(Object.isFrozen(validateRatesArray(sampleRates)), true);

    expectValidation(() => validateRatesArray([]));
    expectValidation(() => validateRatesArray(null));
    expectValidation(() => validateRatesArray({}));
    expectValidation(() =>
      validateRatesArray([
        { period: "hourly", amount: "10.00" },
        { period: "hourly", amount: "20.00" },
      ]),
    );
    expectValidation(() =>
      validateRatesArray([{ period: "hourly", amount: "10.00", extra: 1 }]),
    );
    expectValidation(() =>
      validateRatesArray([{ period: "yearly", amount: "10.00" }]),
    );
  });

  it("strictly validates pricing PUT bodies", () => {
    assert.deepEqual(validatePricingPut({ rates: sampleRates }), {
      rates: [
        { period: "hourly", amount: "1500.00" },
        { period: "monthly", amount: "20000.00" },
      ],
    });
    expectValidation(() => validatePricingPut({}));
    expectValidation(() => validatePricingPut({ rates: [], extra: 1 }));
    expectValidation(() => validatePricingPut(null));
  });

  it("enforces the equipment POST pricing invariant", () => {
    const inquiry = validateEquipmentCreate({
      ...equipmentBase,
      pricingMode: "inquiry_only",
    });
    assert.equal(inquiry.pricingMode, "inquiry_only");
    assert.equal(inquiry.rates, undefined);

    const rated = validateEquipmentCreate({
      ...equipmentBase,
      pricingMode: "rates",
      rates: sampleRates,
    });
    assert.deepEqual(rated.rates, [
      { period: "hourly", amount: "1500.00" },
      { period: "monthly", amount: "20000.00" },
    ]);

    expectValidation(() =>
      validateEquipmentCreate({ ...equipmentBase, pricingMode: "rates" }),
    );
    expectValidation(() =>
      validateEquipmentCreate({
        ...equipmentBase,
        pricingMode: "rates",
        rates: [],
      }),
    );
    expectValidation(() =>
      validateEquipmentCreate({
        ...equipmentBase,
        pricingMode: "rates",
        rates: [{ period: "hourly", amount: "0" }],
      }),
    );
    expectValidation(() =>
      validateEquipmentCreate({
        ...equipmentBase,
        pricingMode: "inquiry_only",
        rates: [{ period: "hourly", amount: "1500.00" }],
      }),
    );
    expectValidation(() => validateEquipmentPatch({ rates: sampleRates }));
  });
});
