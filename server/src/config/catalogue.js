import { loadDbConfig } from "./index.js";
import { loadMediaConfig } from "./media.js";

import { createCatalogueController } from "../controllers/catalogue.js";
import { withTransaction } from "../db/transaction.js";
import { createCloudinaryMediaProvider } from "../integrations/cloudinary-media.js";
import { createCategoriesRepository } from "../repositories/categories.js";
import { createEquipmentImagesRepository } from "../repositories/equipment-images.js";
import { createEquipmentPricingRepository } from "../repositories/equipment-pricing.js";
import { createEquipmentRepository } from "../repositories/equipment.js";
import { createEquipmentSpecificationsRepository } from "../repositories/equipment-specifications.js";
import { createSpecificationTemplatesRepository } from "../repositories/specification-templates.js";
import { createCatalogueRouter } from "../routes/catalogue.js";
import { createCategoryService } from "../services/category-service.js";
import { createEquipmentMediaService } from "../services/equipment-media-service.js";
import { createEquipmentPricingService } from "../services/equipment-pricing-service.js";
import { createEquipmentService } from "../services/equipment-service.js";
import { createEquipmentSpecificationsService } from "../services/equipment-specifications-service.js";
import { createSpecificationTemplateService } from "../services/specification-template-service.js";

export function createCatalogueStack({
  env = process.env,
  repositories = {},
  transaction = null,
  csrf = null,
  mediaConfig = null,
  mediaProvider = null,
} = {}) {
  const dbConfig = loadDbConfig(env);
  const resolvedMediaConfig = mediaConfig ?? loadMediaConfig(env);
  const categoriesRepository =
    repositories.categoriesRepository ??
    createCategoriesRepository({ config: dbConfig });
  const equipmentRepository =
    repositories.equipmentRepository ??
    createEquipmentRepository({ config: dbConfig });
  const equipmentPricingRepository =
    repositories.equipmentPricingRepository ??
    createEquipmentPricingRepository({ config: dbConfig });
  const specificationTemplatesRepository =
    repositories.specificationTemplatesRepository ??
    createSpecificationTemplatesRepository({ config: dbConfig });
  const equipmentSpecificationsRepository =
    repositories.equipmentSpecificationsRepository ??
    createEquipmentSpecificationsRepository({ config: dbConfig });
  const equipmentImagesRepository =
    repositories.equipmentImagesRepository ??
    createEquipmentImagesRepository({ config: dbConfig });
  const provider =
    mediaProvider ??
    createCloudinaryMediaProvider({ config: resolvedMediaConfig });
  const runTransaction =
    transaction ?? ((callback) => withTransaction(callback));

  const categoryService = createCategoryService({
    repository: categoriesRepository,
    withTransaction: runTransaction,
  });
  const equipmentService = createEquipmentService({
    equipmentRepository,
    categoriesRepository,
    pricingRepository: equipmentPricingRepository,
    specificationsRepository: equipmentSpecificationsRepository,
    withTransaction: runTransaction,
  });
  const pricingService = createEquipmentPricingService({
    equipmentRepository,
    pricingRepository: equipmentPricingRepository,
    withTransaction: runTransaction,
  });
  const templateService = createSpecificationTemplateService({
    categoriesRepository,
    templatesRepository: specificationTemplatesRepository,
    withTransaction: runTransaction,
  });
  const specificationService = createEquipmentSpecificationsService({
    equipmentRepository,
    categoriesRepository,
    templatesRepository: specificationTemplatesRepository,
    specificationsRepository: equipmentSpecificationsRepository,
    withTransaction: runTransaction,
  });
  const equipmentMediaService = createEquipmentMediaService({
    equipmentRepository,
    categoriesRepository,
    imagesRepository: equipmentImagesRepository,
    mediaProvider: provider,
    withTransaction: runTransaction,
  });
  const controller = createCatalogueController({
    categoryService,
    equipmentService,
    pricingService,
    templateService,
    specificationService,
    equipmentMediaService,
    csrf,
  });
  const router = createCatalogueRouter({ controller });

  return Object.freeze({ router });
}
