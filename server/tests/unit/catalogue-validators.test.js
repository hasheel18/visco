import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  deriveSlug,
  validateArchiveBody,
  validateCategoryCreate,
  validateCategoryListQuery,
  validateCategoryOrder,
  validateCategoryPatch,
  validateEquipmentCreate,
  validateEquipmentListQuery,
  validateEquipmentPatch,
  validateIdParam,
  ValidationError,
} from "../../src/validators/catalogue.js";

function expectValidation(fn) {
  assert.throws(fn, (error) => error instanceof ValidationError);
}

describe("catalogue validators", () => {
  it("derives and normalizes slugs", () => {
    assert.equal(deriveSlug("  Caméra & Lighting! "), "camera-lighting");
    assert.equal(validateSlugValue("  Mixed-Case "), "mixed-case");
    expectValidation(() => deriveSlug("!!!"));
  });

  it("rejects unknown keys, bad names and control characters", () => {
    expectValidation(() =>
      validateCategoryCreate({ name: "Lights", extra: 1 }),
    );
    expectValidation(() => validateCategoryCreate({ name: "   " }));
    expectValidation(() => validateCategoryCreate({ name: "A".repeat(151) }));
    expectValidation(() => validateCategoryCreate({ name: "Bad\nName" }));
    expectValidation(() =>
      validateEquipmentCreate({
        name: "Rig",
        categoryId: 1,
        trackingMode: "individual",
        pricingMode: "rates",
        slug: "bad_slug",
      }),
    );
    expectValidation(() =>
      validateCategoryCreate({ name: "Lights", slug: "-leading" }),
    );
    expectValidation(() =>
      validateCategoryCreate({ name: "Lights", slug: "double--dash" }),
    );
  });

  it("validates category create defaults and bounds", () => {
    const value = validateCategoryCreate({ name: " Stage Lights " });
    assert.deepEqual(value, {
      name: "Stage Lights",
      slug: "stage-lights",
      description: null,
      parentId: null,
      displayOrder: 0,
    });
    assert.equal(
      validateCategoryCreate({
        name: "Lights",
        slug: "custom-lights",
        description: "Desc",
        parentId: 4,
        displayOrder: 4294967295,
      }).displayOrder,
      4294967295,
    );
    expectValidation(() =>
      validateCategoryCreate({ name: "Lights", parentId: 0 }),
    );
    expectValidation(() =>
      validateCategoryCreate({ name: "Lights", displayOrder: -1 }),
    );
    expectValidation(() =>
      validateCategoryCreate({ name: "Lights", displayOrder: 4294967296 }),
    );
    expectValidation(() =>
      validateCategoryCreate({ name: "Lights", description: "x".repeat(5001) }),
    );
  });

  it("requires at least one field for PATCH and validates optional fields", () => {
    expectValidation(() => validateCategoryPatch({}));
    expectValidation(() => validateEquipmentPatch({}));
    expectValidation(() => validateCategoryPatch({ parentId: "1" }));
    expectValidation(() => validateCategoryPatch({ unknown: true }));
    assert.deepEqual(validateCategoryPatch({ parentId: null }), {
      parentId: null,
    });
    assert.deepEqual(validateEquipmentPatch({ name: " New " }), {
      name: "New",
    });
  });

  it("validates equipment create fields and enums", () => {
    const value = validateEquipmentCreate({
      categoryId: 3,
      name: "Spot Light",
      trackingMode: "bulk",
      pricingMode: "inquiry_only",
    });
    assert.equal(value.slug, "spot-light");
    assert.equal(value.description, null);
    expectValidation(() =>
      validateEquipmentCreate({
        categoryId: 3,
        name: "Spot",
        trackingMode: "serial",
        pricingMode: "rates",
      }),
    );
    expectValidation(() =>
      validateEquipmentCreate({
        categoryId: 3,
        name: "Spot",
        trackingMode: "bulk",
        pricingMode: "quoted",
      }),
    );
    expectValidation(() =>
      validateEquipmentCreate({
        categoryId: 3,
        name: "A".repeat(201),
        trackingMode: "bulk",
        pricingMode: "rates",
      }),
    );
    expectValidation(() =>
      validateEquipmentCreate({
        name: "Spot",
        trackingMode: "bulk",
        pricingMode: "rates",
      }),
    );
  });

  it("validates category ordering sets", () => {
    assert.deepEqual(validateCategoryOrder({ orderedIds: [3, 1, 2] }), {
      parentId: null,
      orderedIds: [3, 1, 2],
    });
    assert.deepEqual(
      validateCategoryOrder({ parentId: null, orderedIds: [2, 1] }),
      { parentId: null, orderedIds: [2, 1] },
    );
    assert.equal(
      validateCategoryOrder({ parentId: 5, orderedIds: [7, 8] }).parentId,
      5,
    );
    expectValidation(() => validateCategoryOrder({ orderedIds: [] }));
    expectValidation(() => validateCategoryOrder({ orderedIds: [1, 1] }));
    expectValidation(() => validateCategoryOrder({ orderedIds: [1, -2] }));
    expectValidation(() =>
      validateCategoryOrder({ parentId: 0, orderedIds: [1] }),
    );
    expectValidation(() =>
      validateCategoryOrder({ parentId: "5", orderedIds: [1] }),
    );
  });

  it("validates list query parameters", () => {
    assert.deepEqual(validateCategoryListQuery({}), {
      includeArchived: false,
      parentId: null,
    });
    assert.deepEqual(
      validateCategoryListQuery({ includeArchived: "true", parentId: "2" }),
      { includeArchived: true, parentId: 2 },
    );
    expectValidation(() =>
      validateCategoryListQuery({ includeArchived: "yes" }),
    );
    expectValidation(() => validateCategoryListQuery({ extra: "1" }));
    assert.deepEqual(validateEquipmentListQuery({}), {
      includeArchived: false,
      categoryId: null,
      q: null,
      page: 1,
      pageSize: 20,
    });
    assert.equal(
      validateEquipmentListQuery({ q: "  Spot  ", page: "2", pageSize: "5" }).q,
      "Spot",
    );
    expectValidation(() => validateEquipmentListQuery({ page: "0" }));
    expectValidation(() => validateEquipmentListQuery({ pageSize: "101" }));
    expectValidation(() => validateEquipmentListQuery({ categoryId: "abc" }));
    expectValidation(() => validateEquipmentListQuery({ q: "x".repeat(201) }));
  });

  it("validates path identifiers and empty archive bodies", () => {
    assert.equal(validateIdParam("42"), 42);
    expectValidation(() => validateIdParam("0"));
    expectValidation(() => validateIdParam("1.5"));
    expectValidation(() => validateIdParam("abc"));
    assert.deepEqual(validateArchiveBody({}), {});
    expectValidation(() => validateArchiveBody(null));
    expectValidation(() => validateArchiveBody(undefined));
    expectValidation(() => validateArchiveBody([]));
    expectValidation(() => validateArchiveBody({ reason: "x" }));
  });
});

function validateSlugValue(value) {
  return validateCategoryCreate({ name: "Any", slug: value }).slug;
}
