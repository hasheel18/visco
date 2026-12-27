import {
  ValidationError,
  hasControlCharacter,
  maxDisplayOrder,
  requireObject,
  validateName,
} from "./catalogue.js";

export const templateValueTypes = Object.freeze([
  "text",
  "number",
  "boolean",
  "date",
]);

const allowedTypes = new Set(templateValueTypes);
const maxNameLength = 150;
const maxUnitLength = 50;
const templateFields = Object.freeze([
  "name",
  "valueType",
  "unit",
  "required",
  "displayOrder",
]);

export function validateTemplateValueType(value) {
  if (typeof value !== "string" || !allowedTypes.has(value)) {
    throw new ValidationError("Template value type is invalid.");
  }
  return value;
}

export function validateTemplateUnit(value) {
  if (value === null) {
    return null;
  }
  if (typeof value !== "string" || hasControlCharacter(value)) {
    throw new ValidationError("Template unit is invalid.");
  }
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > maxUnitLength) {
    throw new ValidationError("Template unit is invalid.");
  }
  return trimmed;
}

export function validateTemplateRequired(value) {
  if (typeof value !== "boolean") {
    throw new ValidationError("Template required flag is invalid.");
  }
  return value;
}

export function validateTemplateDisplayOrder(value) {
  if (!Number.isSafeInteger(value) || value < 0 || value > maxDisplayOrder) {
    throw new ValidationError("Display order is invalid.");
  }
  return value;
}

export function validateTemplateCreate(body) {
  const value = requireObject(body, templateFields);
  return Object.freeze({
    name: validateName(value.name, maxNameLength, "Template name is invalid."),
    valueType: validateTemplateValueType(value.valueType),
    unit: value.unit === undefined ? null : validateTemplateUnit(value.unit),
    required:
      value.required === undefined
        ? false
        : validateTemplateRequired(value.required),
    displayOrder:
      value.displayOrder === undefined
        ? undefined
        : validateTemplateDisplayOrder(value.displayOrder),
  });
}

export function validateTemplatePatch(body) {
  const value = requireObject(body, templateFields);
  if (Object.keys(value).length === 0) {
    throw new ValidationError(
      "Template update must include at least one field.",
    );
  }
  const patch = {};
  if (value.name !== undefined) {
    patch.name = validateName(
      value.name,
      maxNameLength,
      "Template name is invalid.",
    );
  }
  if (value.valueType !== undefined) {
    patch.valueType = validateTemplateValueType(value.valueType);
  }
  if (value.unit !== undefined) {
    patch.unit = validateTemplateUnit(value.unit);
  }
  if (value.required !== undefined) {
    patch.required = validateTemplateRequired(value.required);
  }
  if (value.displayOrder !== undefined) {
    patch.displayOrder = validateTemplateDisplayOrder(value.displayOrder);
  }
  return Object.freeze(patch);
}

export function validateTemplateOrder(body) {
  const value = requireObject(body, ["orderedIds"]);
  if (!Array.isArray(value.orderedIds) || value.orderedIds.length === 0) {
    throw new ValidationError("Ordered template identifiers are invalid.");
  }
  const seen = new Set();
  const orderedIds = value.orderedIds.map((id) => {
    if (!Number.isSafeInteger(id) || id < 1) {
      throw new ValidationError("Ordered template identifier is invalid.");
    }
    if (seen.has(id)) {
      throw new ValidationError(
        "Ordered template identifiers must be distinct.",
      );
    }
    seen.add(id);
    return id;
  });
  return Object.freeze({ orderedIds });
}
