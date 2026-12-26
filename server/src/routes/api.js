import { Router } from "express";

export function createApiRouter({
  healthController,
  authRouter = null,
  adminRouter = null,
}) {
  const router = Router();
  router.get("/health", healthController);
  if (authRouter) {
    router.use("/v1/auth", authRouter);
  }
  if (adminRouter) {
    router.use("/v1/admin", adminRouter);
  }
  return router;
}
