import { MediaProviderError } from "../integrations/cloudinary-media.js";
import { CatalogueError } from "../services/catalogue-errors.js";
import {
  validateEmptyBody,
  validateImageUpload,
  validateOrderedIds,
} from "../validators/equipment-media.js";
import {
  canonicalizeSpecificationNumber,
  validateSpecificationPut,
} from "../validators/equipment-specifications.js";
import {
  canonicalizeAmount,
  validatePricingPut,
} from "../validators/equipment-pricing.js";
import {
  validateTemplateCreate,
  validateTemplateOrder,
  validateTemplatePatch,
} from "../validators/specification-templates.js";
import {
  ValidationError,
  validateArchiveBody,
  validateCategoryCreate,
  validateCategoryListQuery,
  validateCategoryOrder,
  validateCategoryPatch,
  validateEquipmentCreate,
  validateEquipmentListQuery,
  validateEquipmentPatch,
  validateIdParam,
} from "../validators/catalogue.js";

function toIso(value) {
  if (value === null || value === undefined) {
    return null;
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  const raw = String(value);
  return raw.endsWith("Z") ? raw : `${raw.replace(" ", "T")}Z`;
}

function toCategoryDto(row) {
  return Object.freeze({
    id: Number(row.id),
    parentId:
      row.parent_id === null || row.parent_id === undefined
        ? null
        : Number(row.parent_id),
    name: row.name,
    slug: row.slug,
    description: row.description ?? null,
    displayOrder: Number(row.display_order),
    archivedAt: toIso(row.archived_at),
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  });
}

function toEquipmentDto(row) {
  return Object.freeze({
    id: Number(row.id),
    categoryId: Number(row.category_id),
    name: row.name,
    slug: row.slug,
    description: row.description ?? null,
    trackingMode: row.tracking_mode,
    pricingMode: row.pricing_mode,
    featuredOrder:
      row.featured_order === null || row.featured_order === undefined
        ? null
        : Number(row.featured_order),
    archivedAt: toIso(row.archived_at),
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  });
}

function toPricingDto(row) {
  return Object.freeze({
    id: Number(row.id),
    period: row.period,
    amount: canonicalizeAmount(row.amount),
    active: Number(row.active) === 1,
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  });
}

function toTemplateDto(row) {
  return Object.freeze({
    id: Number(row.id),
    categoryId: Number(row.category_id),
    name: row.name,
    valueType: row.value_type,
    unit: row.unit ?? null,
    required: Number(row.required) === 1,
    displayOrder: Number(row.display_order),
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  });
}

function toSpecificationDate(value) {
  if (value instanceof Date) {
    return value.toISOString().slice(0, 10);
  }
  return String(value);
}

function toSpecificationValue(row) {
  if (row.value_type === "text") {
    return row.value_text;
  }
  if (row.value_type === "number") {
    return canonicalizeSpecificationNumber(String(row.value_number));
  }
  if (row.value_type === "boolean") {
    return Number(row.value_boolean) === 1;
  }
  return toSpecificationDate(row.value_date);
}

function toSpecificationDto(row) {
  return Object.freeze({
    id: Number(row.id),
    equipmentId: Number(row.equipment_id),
    templateId:
      row.template_id === null || row.template_id === undefined
        ? null
        : Number(row.template_id),
    name: row.display_name,
    valueType: row.value_type,
    unit: row.display_unit ?? null,
    value: toSpecificationValue(row),
    displayOrder: Number(row.display_order),
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  });
}

function toEquipmentImageDto(row) {
  return Object.freeze({
    id: Number(row.id),
    equipmentId: Number(row.equipment_id),
    url: row.public_url,
    displayOrder: Number(row.display_order),
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  });
}

function sendError(response, error) {
  if (error instanceof MediaProviderError) {
    return response.status(502).json({
      error: {
        code: "MEDIA_PROVIDER_ERROR",
        message: "Image storage could not complete the request.",
      },
    });
  }
  if (error instanceof ValidationError || error instanceof CatalogueError) {
    const status = error instanceof CatalogueError ? error.status : 400;
    return response.status(status).json({
      error: { code: error.code, message: error.message },
    });
  }
  return response.status(500).json({
    error: {
      code: "INTERNAL_ERROR",
      message: "An unexpected error occurred.",
    },
  });
}

export function createCatalogueController({
  categoryService,
  equipmentService,
  pricingService,
  templateService,
  specificationService,
  equipmentMediaService,
  csrf = null,
}) {
  if (
    !categoryService ||
    !equipmentService ||
    !pricingService ||
    !templateService ||
    !specificationService ||
    !equipmentMediaService
  ) {
    throw new Error(
      "Category, equipment, pricing, template, specification and equipment media services are required.",
    );
  }

  async function handle(request, response, action) {
    try {
      const result = await action();
      if (csrf && typeof csrf.rotate === "function") {
        csrf.rotate(response, request.session);
      }
      return response.status(result.status).json(result.body);
    } catch (error) {
      if (csrf && typeof csrf.rotate === "function") {
        csrf.rotate(response, request.session);
      }
      return sendError(response, error);
    }
  }

  return Object.freeze({
    async listCategories(request, response) {
      return handle(request, response, async () => {
        const query = validateCategoryListQuery(request.query ?? {});
        const rows = await categoryService.list(query);
        return {
          status: 200,
          body: { items: rows.map(toCategoryDto) },
        };
      });
    },

    async getCategory(request, response) {
      return handle(request, response, async () => {
        const id = validateIdParam(request.params?.id);
        const row = await categoryService.getById(id);
        return { status: 200, body: toCategoryDto(row) };
      });
    },

    async createCategory(request, response) {
      return handle(request, response, async () => {
        const input = validateCategoryCreate(request.body);
        const row = await categoryService.create(input);
        return { status: 201, body: toCategoryDto(row) };
      });
    },

    async patchCategory(request, response) {
      return handle(request, response, async () => {
        const id = validateIdParam(request.params?.id);
        const input = validateCategoryPatch(request.body);
        const row = await categoryService.patch(id, input);
        return { status: 200, body: toCategoryDto(row) };
      });
    },

    async reorderCategories(request, response) {
      return handle(request, response, async () => {
        const input = validateCategoryOrder(request.body);
        const rows = await categoryService.reorder(input);
        return {
          status: 200,
          body: { items: rows.map(toCategoryDto) },
        };
      });
    },

    async archiveCategory(request, response) {
      return handle(request, response, async () => {
        const id = validateIdParam(request.params?.id);
        validateArchiveBody(request.body);
        const row = await categoryService.archive(id);
        return { status: 200, body: toCategoryDto(row) };
      });
    },

    async listEquipment(request, response) {
      return handle(request, response, async () => {
        const query = validateEquipmentListQuery(request.query ?? {});
        const result = await equipmentService.list(query);
        return {
          status: 200,
          body: {
            items: result.items.map(toEquipmentDto),
            page: query.page,
            pageSize: query.pageSize,
            total: result.total,
          },
        };
      });
    },

    async getEquipment(request, response) {
      return handle(request, response, async () => {
        const id = validateIdParam(request.params?.id);
        const row = await equipmentService.getById(id);
        return { status: 200, body: toEquipmentDto(row) };
      });
    },

    async createEquipment(request, response) {
      return handle(request, response, async () => {
        const input = validateEquipmentCreate(request.body);
        const row = await equipmentService.create(input);
        return { status: 201, body: toEquipmentDto(row) };
      });
    },

    async patchEquipment(request, response) {
      return handle(request, response, async () => {
        const id = validateIdParam(request.params?.id);
        const input = validateEquipmentPatch(request.body);
        const row = await equipmentService.patch(id, input);
        return { status: 200, body: toEquipmentDto(row) };
      });
    },

    async archiveEquipment(request, response) {
      return handle(request, response, async () => {
        const id = validateIdParam(request.params?.id);
        validateArchiveBody(request.body);
        const row = await equipmentService.archive(id);
        return { status: 200, body: toEquipmentDto(row) };
      });
    },

    async getEquipmentPricing(request, response) {
      return handle(request, response, async () => {
        const id = validateIdParam(request.params?.id);
        const result = await pricingService.getPricing(id);
        return {
          status: 200,
          body: {
            pricingMode: result.pricingMode,
            currency: "LKR",
            rates: result.rates.map(toPricingDto),
          },
        };
      });
    },

    async putEquipmentPricing(request, response) {
      return handle(request, response, async () => {
        const id = validateIdParam(request.params?.id);
        const input = validatePricingPut(request.body);
        const result = await pricingService.replaceRates(id, input);
        return {
          status: 200,
          body: {
            pricingMode: result.pricingMode,
            currency: "LKR",
            rates: result.rates.map(toPricingDto),
          },
        };
      });
    },

    async listSpecificationTemplates(request, response) {
      return handle(request, response, async () => {
        const id = validateIdParam(request.params?.id);
        const rows = await templateService.getByCategory(id);
        return {
          status: 200,
          body: { items: rows.map(toTemplateDto) },
        };
      });
    },

    async getSpecificationTemplate(request, response) {
      return handle(request, response, async () => {
        const id = validateIdParam(request.params?.id);
        const row = await templateService.getById(id);
        return { status: 200, body: toTemplateDto(row) };
      });
    },

    async createSpecificationTemplate(request, response) {
      return handle(request, response, async () => {
        const id = validateIdParam(request.params?.id);
        const input = validateTemplateCreate(request.body);
        const row = await templateService.create(id, input);
        return { status: 201, body: toTemplateDto(row) };
      });
    },

    async patchSpecificationTemplate(request, response) {
      return handle(request, response, async () => {
        const id = validateIdParam(request.params?.id);
        const input = validateTemplatePatch(request.body);
        const row = await templateService.patch(id, input);
        return { status: 200, body: toTemplateDto(row) };
      });
    },

    async reorderSpecificationTemplates(request, response) {
      return handle(request, response, async () => {
        const id = validateIdParam(request.params?.id);
        const input = validateTemplateOrder(request.body);
        const rows = await templateService.reorder(id, input.orderedIds);
        return {
          status: 200,
          body: { items: rows.map(toTemplateDto) },
        };
      });
    },

    async getEquipmentSpecifications(request, response) {
      return handle(request, response, async () => {
        const id = validateIdParam(request.params?.id);
        const rows = await specificationService.getByEquipment(id);
        return {
          status: 200,
          body: { items: rows.map(toSpecificationDto) },
        };
      });
    },

    async putEquipmentSpecifications(request, response) {
      return handle(request, response, async () => {
        const id = validateIdParam(request.params?.id);
        const input = validateSpecificationPut(request.body);
        const rows = await specificationService.replace(id, input);
        return {
          status: 200,
          body: { items: rows.map(toSpecificationDto) },
        };
      });
    },

    async deleteSpecificationTemplate(request, response) {
      return handle(request, response, async () => {
        const id = validateIdParam(request.params?.id);
        validateArchiveBody(request.body);
        const result = await templateService.remove(id);
        return {
          status: 200,
          body: {
            detached: result.detached,
            template: toTemplateDto(result.template),
          },
        };
      });
    },

    async listFeaturedEquipment(request, response) {
      return handle(request, response, async () => {
        const rows = await equipmentService.getFeatured();
        return {
          status: 200,
          body: { items: rows.map(toEquipmentDto) },
        };
      });
    },

    async putFeaturedEquipmentOrder(request, response) {
      return handle(request, response, async () => {
        const input = validateOrderedIds(request.body);
        const rows = await equipmentService.reorderFeatured(input.orderedIds);
        return {
          status: 200,
          body: { items: rows.map(toEquipmentDto) },
        };
      });
    },

    async listEquipmentImages(request, response) {
      return handle(request, response, async () => {
        const id = validateIdParam(request.params?.id);
        const rows = await equipmentMediaService.list(id);
        return {
          status: 200,
          body: { items: rows.map(toEquipmentImageDto) },
        };
      });
    },

    async postEquipmentImage(request, response) {
      return handle(request, response, async () => {
        const id = validateIdParam(request.params?.id);
        const input = validateImageUpload(request.body);
        const row = await equipmentMediaService.upload(id, input);
        return {
          status: 201,
          body: toEquipmentImageDto(row),
        };
      });
    },

    async putEquipmentImagesOrder(request, response) {
      return handle(request, response, async () => {
        const id = validateIdParam(request.params?.id);
        const input = validateOrderedIds(request.body);
        const rows = await equipmentMediaService.reorder(id, input.orderedIds);
        return {
          status: 200,
          body: { items: rows.map(toEquipmentImageDto) },
        };
      });
    },

    async deleteEquipmentImage(request, response) {
      return handle(request, response, async () => {
        const id = validateIdParam(request.params?.id);
        const imageId = validateIdParam(request.params?.imageId);
        validateEmptyBody(request.body);
        const row = await equipmentMediaService.remove(id, imageId);
        return {
          status: 200,
          body: { deleted: toEquipmentImageDto(row) },
        };
      });
    },
  });
}
