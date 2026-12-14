import { Router } from "express";

export function createApiRouter({ healthController }) {
  const router = Router();
  router.get("/health", healthController);
  return router;
}
