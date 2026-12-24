import { Router } from "express";

export function createApiRouter({ healthController, authRouter = null }) {
  const router = Router();
  router.get("/health", healthController);
  if (authRouter) {
    router.use("/v1/auth", authRouter);
  }
  return router;
}
