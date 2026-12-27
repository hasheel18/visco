const errorStatuses = Object.freeze({
  UNAUTHORIZED: 401,
  VALIDATION_ERROR: 400,
  HIERARCHY_DEPTH_EXCEEDED: 400,
  CATEGORY_CYCLE: 400,
  NOT_FOUND: 404,
  CATEGORY_NOT_FOUND: 404,
  PARENT_NOT_FOUND: 404,
  CATEGORY_ARCHIVED: 409,
  CATEGORY_IN_USE: 409,
  CATEGORY_HAS_ACTIVE_CHILDREN: 409,
  SLUG_CONFLICT: 409,
  ARCHIVED_RECORD: 409,
  ALREADY_ARCHIVED: 409,
  ORDER_CONFLICT: 409,
  PRICING_TRANSITION_INVALID: 409,
  PRICING_CONFLICT: 409,
  CATEGORY_HAS_TEMPLATES: 409,
  TEMPLATE_NAME_CONFLICT: 409,
  TEMPLATE_HAS_VALUES: 409,
  TEMPLATE_CONFLICT: 409,
});

export class CatalogueError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "CatalogueError";
    this.code = code;
    this.status = errorStatuses[code] ?? 500;
  }
}

export function isDuplicateEntryError(error) {
  return error?.code === "ER_DUP_ENTRY" || error?.errno === 1062;
}
