import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { ValidationError } from "../../src/validators/catalogue.js";
import {
  validateTemplateCreate,
  validateTemplateOrder,
  validateTemplatePatch,
  validateTemplateRequired,
  validateTemplateUnit,
  validateTemplateValueType,
} from "../../src/validators/specification-templates.js";

function expectValidation(fn) {
  assert.throws(fn, (error) => error instanceof ValidationError);
}

const baseTemplate = {
  name: "  Operating Weight  ",
  valueType: "number",
};

describe("specification template validators", () => {
  it("validates names, units, types, booleans and display order", () => {
    assert.equal(validateTemplateValueType("date"), "date");
    for (const value of ["Number", "", null, 1, undefined]) {
      expectValidation(() => validateTemplateValueType(value));
    }

    assert.equal(validateTemplateUnit("  kg  "), "kg");
    assert.equal(validateTemplateUnit(null), null);
    for (const value of ["", "   ", "x".repeat(51), "kg\n", 5]) {
      expectValidation(() => validateTemplateUnit(value));
    }

    assert.equal(validateTemplateRequired(false), false);
    for (const value of [0, 1, "true", null, undefined]) {
      expectValidation(() => validateTemplateRequired(value));
    }
  });

  it("validates create defaults, upper bounds and strict keys", () => {
    assert.deepEqual(validateTemplateCreate(baseTemplate), {
      name: "Operating Weight",
      valueType: "number",
      unit: null,
      required: false,
      displayOrder: undefined,
    });
    assert.deepEqual(
      validateTemplateCreate({
        ...baseTemplate,
        unit: " kg ",
        required: true,
        displayOrder: 4294967295,
      }),
      {
        name: "Operating Weight",
        valueType: "number",
        unit: "kg",
        required: true,
        displayOrder: 4294967295,
      },
    );

    expectValidation(() =>
      validateTemplateCreate({ ...baseTemplate, name: "" }),
    );
    expectValidation(() =>
      validateTemplateCreate({ ...baseTemplate, name: "x".repeat(151) }),
    );
    expectValidation(() =>
      validateTemplateCreate({ ...baseTemplate, name: "Bad\nName" }),
    );
    expectValidation(() =>
      validateTemplateCreate({ ...baseTemplate, displayOrder: -1 }),
    );
    expectValidation(() =>
      validateTemplateCreate({ ...baseTemplate, displayOrder: 4294967296 }),
    );
    expectValidation(() =>
      validateTemplateCreate({ ...baseTemplate, required: 1 }),
    );
    expectValidation(() =>
      validateTemplateCreate({ ...baseTemplate, extra: 1 }),
    );
    expectValidation(() => validateTemplateCreate(null));
    expectValidation(() => validateTemplateCreate([]));
  });

  it("requires at least one field for PATCH and validates present fields", () => {
    assert.deepEqual(validateTemplatePatch({ unit: null }), { unit: null });
    assert.deepEqual(validateTemplatePatch({ required: true }), {
      required: true,
    });
    assert.deepEqual(validateTemplatePatch({ displayOrder: 0 }), {
      displayOrder: 0,
    });
    expectValidation(() => validateTemplatePatch({}));
    expectValidation(() => validateTemplatePatch(null));
    expectValidation(() => validateTemplatePatch({ categoryId: 1 }));
    expectValidation(() => validateTemplatePatch({ valueType: "integer" }));
    expectValidation(() => validateTemplatePatch({ unit: "   " }));
    expectValidation(() => validateTemplatePatch({ displayOrder: "2" }));
    expectValidation(() => validateTemplatePatch({ required: "false" }));
  });

  it("validates full-set distinct ordered identifiers", () => {
    assert.deepEqual(validateTemplateOrder({ orderedIds: [3, 1, 2] }), {
      orderedIds: [3, 1, 2],
    });
    expectValidation(() => validateTemplateOrder({ orderedIds: [] }));
    expectValidation(() => validateTemplateOrder({ orderedIds: [1, 1] }));
    expectValidation(() => validateTemplateOrder({ orderedIds: [1, 0] }));
    expectValidation(() =>
      validateTemplateOrder({ orderedIds: [1], extra: true }),
    );
    expectValidation(() => validateTemplateOrder(null));
  });
});
