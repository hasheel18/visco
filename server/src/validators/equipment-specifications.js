import {
  ValidationError,
  hasControlCharacter,
  requireObject,
  validateName,
} from "./catalogue.js";
import {
  validateTemplateUnit,
  validateTemplateValueType,
} from "./specification-templates.js";

const maxTextLength = 1000;
const maxNameLength = 150;
const numberPattern = /^-?\d{1,14}(?:\.\d{1,6})?$/;
const datePattern = /^(\d{4})-(\d{2})-(\d{2})$/;
const minDateYear = 1000;
const maxDateYear = 9999;
const templateBackedKeys = Object.freeze(["templateId", "value"]);
const customKeys = Object.freeze(["name", "valueType", "unit", "value"]);
const detachKeys = Object.freeze(["specificationId", "detach"]);

function requirePositiveId(value, message) {
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new ValidationError(message);
  }
  return value;
}

export function canonicalizeSpecificationNumber(value) {
  if (typeof value !== "string" || !numberPattern.test(value)) {
    throw new ValidationError("Specification number value is invalid.");
  }
  const negative = value.startsWith("-");
  const unsigned = negative ? value.slice(1) : value;
  const [whole, fraction = ""] = unsigned.split(".");
  const trimmedWhole = whole.replace(/^0+(?=\d)/, "");
  const paddedFraction = fraction.padEnd(6, "0");
  const isZero = !/[1-9]/.test(`${trimmedWhole}${paddedFraction}`);
  return `${negative && !isZero ? "-" : ""}${trimmedWhole}.${paddedFraction}`;
}

export function validateSpecificationDate(value) {
  if (typeof value !== "string") {
    throw new ValidationError("Specification date value is invalid.");
  }
  const match = datePattern.exec(value);
  if (!match) {
    throw new ValidationError("Specification date value is invalid.");
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (
    year < minDateYear ||
    year > maxDateYear ||
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31
  ) {
    throw new ValidationError("Specification date value is invalid.");
  }
  const parsed = new Date(Date.UTC(year, month - 1, day));
  if (
    parsed.getUTCFullYear() !== year ||
    parsed.getUTCMonth() !== month - 1 ||
    parsed.getUTCDate() !== day
  ) {
    throw new ValidationError("Specification date value is invalid.");
  }
  return value;
}

export function validateSpecificationValue(valueType, value) {
  const type = validateTemplateValueType(valueType);
  if (type === "text") {
    if (typeof value !== "string" || hasControlCharacter(value, true)) {
      throw new ValidationError("Specification text value is invalid.");
    }
    const trimmed = value.trim();
    if (trimmed.length === 0 || trimmed.length > maxTextLength) {
      throw new ValidationError("Specification text value is invalid.");
    }
    return trimmed;
  }
  if (type === "number") {
    return canonicalizeSpecificationNumber(value);
  }
  if (type === "boolean") {
    if (typeof value !== "boolean") {
      throw new ValidationError("Specification boolean value is invalid.");
    }
    return value;
  }
  return validateSpecificationDate(value);
}

function validateTemplateBackedEntry(item) {
  const value = requireObject(item, templateBackedKeys);
  if ("value" in value === false) {
    throw new ValidationError("Specification value is required.");
  }
  return Object.freeze({
    kind: "template",
    templateId: requirePositiveId(
      value.templateId,
      "Template identifier is invalid.",
    ),
    value: value.value,
  });
}

function validateCustomEntry(item) {
  const value = requireObject(item, customKeys);
  if ("value" in value === false) {
    throw new ValidationError("Specification value is required.");
  }
  const name = validateName(
    value.name,
    maxNameLength,
    "Custom specification name is invalid.",
  );
  const valueType = validateTemplateValueType(value.valueType);
  const unit =
    value.unit === undefined ? null : validateTemplateUnit(value.unit);
  return Object.freeze({
    kind: "custom",
    name,
    valueType,
    unit,
    value: validateSpecificationValue(valueType, value.value),
  });
}

function validateDetachEntry(item) {
  const value = requireObject(item, detachKeys);
  if (value.detach !== true) {
    throw new ValidationError("Detachment flag must be true.");
  }
  return Object.freeze({
    kind: "detach",
    specificationId: requirePositiveId(
      value.specificationId,
      "Specification identifier is invalid.",
    ),
  });
}

function validateSpecificationEntry(item) {
  if (
    item === undefined ||
    typeof item !== "object" ||
    item === null ||
    Array.isArray(item)
  ) {
    throw new ValidationError("Specification entry is invalid.");
  }
  if ("detach" in item) {
    return validateDetachEntry(item);
  }
  if ("templateId" in item) {
    return validateTemplateBackedEntry(item);
  }
  return validateCustomEntry(item);
}

export function validateSpecificationPut(body) {
  const value = requireObject(body, ["specifications"]);
  if (!Array.isArray(value.specifications)) {
    throw new ValidationError("Specifications array is required.");
  }
  const seenTemplates = new Set();
  const seenDetachIds = new Set();
  const seenCustomNames = new Set();
  const specifications = value.specifications.map((item) => {
    const entry = validateSpecificationEntry(item);
    if (entry.kind === "template") {
      if (seenTemplates.has(entry.templateId)) {
        throw new ValidationError("Template identifiers must be distinct.");
      }
      seenTemplates.add(entry.templateId);
    } else if (entry.kind === "detach") {
      if (seenDetachIds.has(entry.specificationId)) {
        throw new ValidationError(
          "Specification identifiers must be distinct.",
        );
      }
      seenDetachIds.add(entry.specificationId);
    } else {
      const key = entry.name.toLowerCase();
      if (seenCustomNames.has(key)) {
        throw new ValidationError(
          "Custom specification names must be distinct.",
        );
      }
      seenCustomNames.add(key);
    }
    return entry;
  });
  return Object.freeze({ specifications });
}
