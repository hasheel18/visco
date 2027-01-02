import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { ValidationError } from "../../src/validators/catalogue.js";
import {
  canonicalizeSpecificationNumber,
  validateSpecificationDate,
  validateSpecificationPut,
  validateSpecificationValue,
} from "../../src/validators/equipment-specifications.js";

function expectValidation(fn) {
  assert.throws(fn, (error) => error instanceof ValidationError);
}

describe("equipment specification validators", () => {
  it("canonicalizes exact decimal numbers without floating-point arithmetic", () => {
    assert.equal(canonicalizeSpecificationNumber("12500"), "12500.000000");
    assert.equal(canonicalizeSpecificationNumber("12500.5"), "12500.500000");
    assert.equal(canonicalizeSpecificationNumber("-0.000125"), "-0.000125");
    assert.equal(
      canonicalizeSpecificationNumber("00000000000001.250000"),
      "1.250000",
    );
    assert.equal(canonicalizeSpecificationNumber("-0"), "0.000000");
    assert.equal(
      canonicalizeSpecificationNumber("99999999999999.999999"),
      "99999999999999.999999",
    );
    assert.equal(
      canonicalizeSpecificationNumber("-99999999999999.999999"),
      "-99999999999999.999999",
    );
    for (const value of [
      12.5,
      null,
      undefined,
      "1e5",
      "1.0000001",
      "100000000000000",
      "+1.0",
      "1.",
      ".5",
      " 1 ",
      "1,5",
    ]) {
      expectValidation(() => canonicalizeSpecificationNumber(value));
    }
  });

  it("validates calendar-valid dates inside the MySQL DATE range", () => {
    assert.equal(validateSpecificationDate("2026-02-28"), "2026-02-28");
    assert.equal(validateSpecificationDate("2024-02-29"), "2024-02-29");
    assert.equal(validateSpecificationDate("1000-01-01"), "1000-01-01");
    assert.equal(validateSpecificationDate("9999-12-31"), "9999-12-31");
    for (const value of [
      "2026-02-29",
      "2026-04-31",
      "2026-13-01",
      "2026-00-10",
      "0999-12-31",
      "2026-1-1",
      "2026/01/01",
      "2026-01-01T00:00:00Z",
      new Date("2026-01-01"),
      null,
    ]) {
      expectValidation(() => validateSpecificationDate(value));
    }
  });

  it("validates all four typed values with strict canonicalization", () => {
    assert.equal(
      validateSpecificationValue("text", "  Line 1\nLine 2\t "),
      "Line 1\nLine 2",
    );
    assert.equal(
      validateSpecificationValue("text", "x".repeat(1000)),
      "x".repeat(1000),
    );
    assert.equal(validateSpecificationValue("number", "3.5"), "3.500000");
    assert.equal(validateSpecificationValue("boolean", false), false);
    assert.equal(
      validateSpecificationValue("date", "2026-01-31"),
      "2026-01-31",
    );

    expectValidation(() => validateSpecificationValue("integer", "1"));
    expectValidation(() => validateSpecificationValue("text", "   "));
    expectValidation(() =>
      validateSpecificationValue("text", "x".repeat(1001)),
    );
    expectValidation(() =>
      validateSpecificationValue("text", `bad${String.fromCharCode(0)}value`),
    );
    expectValidation(() => validateSpecificationValue("text", 42));
    expectValidation(() => validateSpecificationValue("number", 42));
    expectValidation(() => validateSpecificationValue("boolean", "true"));
    expectValidation(() => validateSpecificationValue("boolean", 1));
    expectValidation(() => validateSpecificationValue("date", "2026-02-30"));
  });

  it("enforces strict request keys and distinct identifiers", () => {
    assert.deepEqual(validateSpecificationPut({ specifications: [] }), {
      specifications: [],
    });
    expectValidation(() => validateSpecificationPut(null));
    expectValidation(() => validateSpecificationPut({}));
    expectValidation(() => validateSpecificationPut({ specifications: {} }));
    expectValidation(() =>
      validateSpecificationPut({ specifications: [], extra: 1 }),
    );
    expectValidation(() =>
      validateSpecificationPut({
        specifications: [
          { templateId: 1, value: "a" },
          { templateId: 1, value: "b" },
        ],
      }),
    );
    expectValidation(() =>
      validateSpecificationPut({
        specifications: [
          { specificationId: 5, detach: true },
          { specificationId: 5, detach: true },
        ],
      }),
    );
    expectValidation(() =>
      validateSpecificationPut({
        specifications: [
          { name: "Power", valueType: "text", value: "A" },
          { name: "power", valueType: "number", value: "1" },
        ],
      }),
    );
  });

  it("validates template-backed, custom and detachment entries without conflicting fields", () => {
    const result = validateSpecificationPut({
      specifications: [
        { templateId: 1, value: "  Example  " },
        {
          name: "  Custom specification  ",
          valueType: "text",
          unit: " mm ",
          value: " Example ",
        },
        { name: "No unit", valueType: "boolean", unit: null, value: true },
        { specificationId: 123, detach: true },
      ],
    });
    assert.deepEqual(result.specifications, [
      { kind: "template", templateId: 1, value: "  Example  " },
      {
        kind: "custom",
        name: "Custom specification",
        valueType: "text",
        unit: "mm",
        value: "Example",
      },
      {
        kind: "custom",
        name: "No unit",
        valueType: "boolean",
        unit: null,
        value: true,
      },
      { kind: "detach", specificationId: 123 },
    ]);

    for (const entry of [
      { templateId: 1, name: "Override", value: "Example" },
      { name: "Bad", valueType: "text", value: "Example", extra: true },
      { name: "  ", valueType: "text", value: "Example" },
      { name: "Bad\nName", valueType: "text", value: "Example" },
      { name: "x".repeat(151), valueType: "text", value: "Example" },
      {
        name: "Unit",
        valueType: "text",
        unit: "x".repeat(51),
        value: "Example",
      },
      { name: "Unit", valueType: "text", unit: "  ", value: "Example" },
      { specificationId: 123, detach: false },
      { specificationId: 123, detach: "true" },
      { specificationId: 123, detach: true, value: "Example" },
      { specificationId: 0, detach: true },
      { templateId: 0, value: "Example" },
      { templateId: 1 },
      { name: "Missing value", valueType: "text" },
      [],
      null,
    ]) {
      expectValidation(() =>
        validateSpecificationPut({ specifications: [entry] }),
      );
    }
  });
});
