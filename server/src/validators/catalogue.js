import { validateRatesArray } from "./equipment-pricing.js";

const categoryNameMaxLength = 150;
const equipmentNameMaxLength = 200;
const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export function hasControlCharacter(value, allowWhitespace = false) {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code === 0x7f || code < 0x20) {
      if (
        allowWhitespace &&
        (code === 0x09 || code === 0x0a || code === 0x0d)
      ) {
        continue;
      }
      return true;
    }
  }
  return false;
}
const maxDescriptionLength = 5000;
export const maxDisplayOrder = 4294967295;
const maxPage = 1000000;
const maxPageSize = 100;
const trackingModes = new Set(["individual", "bulk"]);
const pricingModes = new Set(["rates", "inquiry_only"]);

export class ValidationError extends Error {
  constructor(message = "Catalogue request is invalid.") {
    super(message);
    this.name = "ValidationError";
    this.code = "VALIDATION_ERROR";
  }
}

export function requireObject(body, allowedKeys) {
  if (
    body === undefined ||
    typeof body !== "object" ||
    body === null ||
    Array.isArray(body)
  ) {
    throw new ValidationError();
  }
  for (const key of Object.keys(body)) {
    if (!allowedKeys.includes(key)) {
      throw new ValidationError();
    }
  }
  return body;
}

function requirePositiveId(value, message) {
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new ValidationError(message);
  }
  return value;
}

export function validateName(value, maxLength, message) {
  if (
    typeof value !== "string" ||
    hasControlCharacter(value) ||
    value.trim().length === 0 ||
    value.trim().length > maxLength
  ) {
    throw new ValidationError(message);
  }
  return value.trim();
}

function validateDescription(value) {
  if (value === null || value === undefined) {
    return null;
  }
  if (
    typeof value !== "string" ||
    hasControlCharacter(value, true) ||
    value.length > maxDescriptionLength
  ) {
    throw new ValidationError("Catalogue description is invalid.");
  }
  return value;
}

function validateSlug(value, maxLength) {
  if (typeof value !== "string") {
    throw new ValidationError("Slug is invalid.");
  }
  const normalized = value.trim().toLowerCase();
  if (
    normalized.length === 0 ||
    normalized.length > maxLength ||
    !slugPattern.test(normalized)
  ) {
    throw new ValidationError("Slug is invalid.");
  }
  return normalized;
}

export function deriveSlug(name) {
  const slug = name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  if (slug.length === 0) {
    throw new ValidationError("A valid slug could not be derived from name.");
  }
  return slug;
}

function resolveSlug(inputSlug, name, maxLength) {
  if (inputSlug === undefined) {
    return deriveSlug(name).slice(0, maxLength).replace(/-+$/g, "");
  }
  return validateSlug(inputSlug, maxLength);
}

function validateDisplayOrder(value) {
  if (!Number.isSafeInteger(value) || value < 0 || value > maxDisplayOrder) {
    throw new ValidationError("Display order is invalid.");
  }
  return value;
}

function validateParentId(value) {
  if (value === null) {
    return null;
  }
  return requirePositiveId(value, "Parent category identifier is invalid.");
}

function validateCategoryId(value) {
  return requirePositiveId(value, "Category identifier is invalid.");
}

function validateTrackingMode(value) {
  if (typeof value !== "string" || !trackingModes.has(value)) {
    throw new ValidationError("Tracking mode is invalid.");
  }
  return value;
}

function validatePricingMode(value) {
  if (typeof value !== "string" || !pricingModes.has(value)) {
    throw new ValidationError("Pricing mode is invalid.");
  }
  return value;
}

export function validateCategoryCreate(body) {
  const value = requireObject(body, [
    "name",
    "slug",
    "description",
    "parentId",
    "displayOrder",
  ]);
  const name = validateName(
    value.name,
    categoryNameMaxLength,
    "Category name is invalid.",
  );
  return Object.freeze({
    name,
    slug:
      value.slug === undefined
        ? deriveSlug(name).slice(0, categoryNameMaxLength).replace(/-+$/g, "")
        : validateSlug(value.slug, categoryNameMaxLength),
    description: validateDescription(value.description),
    parentId:
      value.parentId === undefined ? null : validateParentId(value.parentId),
    displayOrder:
      value.displayOrder === undefined
        ? 0
        : validateDisplayOrder(value.displayOrder),
  });
}

export function validateCategoryPatch(body) {
  const value = requireObject(body, [
    "name",
    "slug",
    "description",
    "parentId",
    "displayOrder",
  ]);
  if (Object.keys(value).length === 0) {
    throw new ValidationError(
      "Category update must include at least one field.",
    );
  }
  const patch = {};
  if (value.name !== undefined) {
    patch.name = validateName(
      value.name,
      categoryNameMaxLength,
      "Category name is invalid.",
    );
  }
  if (value.slug !== undefined) {
    patch.slug = validateSlug(value.slug, categoryNameMaxLength);
  }
  if (value.description !== undefined) {
    patch.description = validateDescription(value.description);
  }
  if (value.parentId !== undefined) {
    patch.parentId = validateParentId(value.parentId);
  }
  if (value.displayOrder !== undefined) {
    patch.displayOrder = validateDisplayOrder(value.displayOrder);
  }
  return Object.freeze(patch);
}

export function validateCategoryOrder(body) {
  const value = requireObject(body, ["parentId", "orderedIds"]);
  const parentId =
    value.parentId === undefined ? null : validateParentId(value.parentId);
  if (!Array.isArray(value.orderedIds) || value.orderedIds.length === 0) {
    throw new ValidationError("Ordered category identifiers are invalid.");
  }
  const seen = new Set();
  const orderedIds = value.orderedIds.map((id) => {
    const parsed = requirePositiveId(
      id,
      "Ordered category identifier is invalid.",
    );
    if (seen.has(parsed)) {
      throw new ValidationError(
        "Ordered category identifiers must be distinct.",
      );
    }
    seen.add(parsed);
    return parsed;
  });
  return Object.freeze({ parentId, orderedIds });
}

export function validateEquipmentCreate(body) {
  const value = requireObject(body, [
    "categoryId",
    "name",
    "slug",
    "description",
    "trackingMode",
    "pricingMode",
    "rates",
  ]);
  const name = validateName(
    value.name,
    equipmentNameMaxLength,
    "Equipment name is invalid.",
  );
  const pricingMode = validatePricingMode(value.pricingMode);
  const result = {
    categoryId: validateCategoryId(value.categoryId),
    name,
    slug: resolveSlug(value.slug, name, equipmentNameMaxLength),
    description: validateDescription(value.description),
    trackingMode: validateTrackingMode(value.trackingMode),
    pricingMode,
  };
  if (pricingMode === "rates") {
    result.rates = validateRatesArray(value.rates);
  } else if (value.rates !== undefined) {
    throw new ValidationError(
      "Inquiry-only equipment cannot include pricing rates.",
    );
  }
  return Object.freeze(result);
}

export function validateEquipmentPatch(body) {
  const value = requireObject(body, [
    "categoryId",
    "name",
    "slug",
    "description",
    "trackingMode",
    "pricingMode",
  ]);
  if (Object.keys(value).length === 0) {
    throw new ValidationError(
      "Equipment update must include at least one field.",
    );
  }
  const patch = {};
  if (value.categoryId !== undefined) {
    patch.categoryId = validateCategoryId(value.categoryId);
  }
  if (value.name !== undefined) {
    patch.name = validateName(
      value.name,
      equipmentNameMaxLength,
      "Equipment name is invalid.",
    );
  }
  if (value.slug !== undefined) {
    patch.slug = validateSlug(value.slug, equipmentNameMaxLength);
  }
  if (value.description !== undefined) {
    patch.description = validateDescription(value.description);
  }
  if (value.trackingMode !== undefined) {
    patch.trackingMode = validateTrackingMode(value.trackingMode);
  }
  if (value.pricingMode !== undefined) {
    patch.pricingMode = validatePricingMode(value.pricingMode);
  }
  return Object.freeze(patch);
}

function parseIdQuery(value, key) {
  if (value === undefined) {
    return null;
  }
  if (typeof value !== "string" || !/^\d+$/.test(value)) {
    throw new ValidationError(`Query parameter ${key} is invalid.`);
  }
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 1) {
    throw new ValidationError(`Query parameter ${key} is invalid.`);
  }
  return parsed;
}

function parseIncludeArchived(query) {
  if (query.includeArchived === undefined) {
    return false;
  }
  if (query.includeArchived === "true") {
    return true;
  }
  if (query.includeArchived === "false") {
    return false;
  }
  throw new ValidationError("Query parameter includeArchived is invalid.");
}

export function validateCategoryListQuery(query) {
  requireObject(query, ["includeArchived", "parentId"]);
  return Object.freeze({
    includeArchived: parseIncludeArchived(query),
    parentId: parseIdQuery(query.parentId, "parentId"),
  });
}

export function validateEquipmentListQuery(query) {
  requireObject(query, [
    "includeArchived",
    "categoryId",
    "q",
    "page",
    "pageSize",
  ]);
  const q = query.q === undefined ? null : query.q;
  if (q !== null && (typeof q !== "string" || q.length > 200)) {
    throw new ValidationError("Query parameter q is invalid.");
  }
  const page = query.page === undefined ? 1 : Number(query.page);
  const pageSize = query.pageSize === undefined ? 20 : Number(query.pageSize);
  if (
    typeof query.page !== "undefined" &&
    (typeof query.page !== "string" || !/^\d+$/.test(query.page))
  ) {
    throw new ValidationError("Query parameter page is invalid.");
  }
  if (
    typeof query.pageSize !== "undefined" &&
    (typeof query.pageSize !== "string" || !/^\d+$/.test(query.pageSize))
  ) {
    throw new ValidationError("Query parameter pageSize is invalid.");
  }
  if (
    !Number.isSafeInteger(page) ||
    page < 1 ||
    page > maxPage ||
    !Number.isSafeInteger(pageSize) ||
    pageSize < 1 ||
    pageSize > maxPageSize
  ) {
    throw new ValidationError("Pagination parameters are invalid.");
  }
  return Object.freeze({
    includeArchived: parseIncludeArchived(query),
    categoryId: parseIdQuery(query.categoryId, "categoryId"),
    q: q === null || q.trim() === "" ? null : q.trim(),
    page,
    pageSize,
  });
}

export function validateArchiveBody(body) {
  requireObject(body, []);
  return Object.freeze({});
}

export function validateIdParam(raw) {
  if (typeof raw !== "string" || !/^\d+$/.test(raw)) {
    throw new ValidationError("Identifier is invalid.");
  }
  const id = Number(raw);
  if (!Number.isSafeInteger(id) || id < 1) {
    throw new ValidationError("Identifier is invalid.");
  }
  return id;
}
