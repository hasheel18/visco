import { Router } from "express";

import { requireVerifiedAdminSession } from "../middleware/admin-auth.js";

export function createCatalogueRouter({ controller }) {
  if (!controller || typeof controller.createCategory !== "function") {
    throw new Error("A catalogue controller is required.");
  }

  const router = Router();
  router.use(requireVerifiedAdminSession);

  router.get("/categories", controller.listCategories);
  router.put("/categories/order", controller.reorderCategories);
  router.get("/categories/:id", controller.getCategory);
  router.post("/categories", controller.createCategory);
  router.patch("/categories/:id", controller.patchCategory);
  router.post("/categories/:id/archive", controller.archiveCategory);
  router.get(
    "/categories/:id/specification-templates",
    controller.listSpecificationTemplates,
  );
  router.post(
    "/categories/:id/specification-templates",
    controller.createSpecificationTemplate,
  );
  router.put(
    "/categories/:id/specification-templates/order",
    controller.reorderSpecificationTemplates,
  );
  router.get(
    "/specification-templates/:id",
    controller.getSpecificationTemplate,
  );
  router.patch(
    "/specification-templates/:id",
    controller.patchSpecificationTemplate,
  );
  router.delete(
    "/specification-templates/:id",
    controller.deleteSpecificationTemplate,
  );

  router.get("/equipment", controller.listEquipment);
  router.get("/equipment/:id", controller.getEquipment);
  router.post("/equipment", controller.createEquipment);
  router.patch("/equipment/:id", controller.patchEquipment);
  router.post("/equipment/:id/archive", controller.archiveEquipment);
  router.get("/equipment/:id/pricing", controller.getEquipmentPricing);
  router.put("/equipment/:id/pricing", controller.putEquipmentPricing);
  router.get(
    "/equipment/:id/specifications",
    controller.getEquipmentSpecifications,
  );
  router.put(
    "/equipment/:id/specifications",
    controller.putEquipmentSpecifications,
  );

  return router;
}
