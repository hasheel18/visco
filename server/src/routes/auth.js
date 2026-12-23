import { Router } from "express";

export function createAuthRouter({ controller }) {
  if (!controller || typeof controller.login !== "function") {
    throw new Error("An auth controller is required.");
  }

  const router = Router();
  router.get("/session", controller.getSession);
  router.post("/login", controller.login);
  router.post("/totp-verify", controller.verifyTotp);
  router.post("/logout", controller.logout);
  router.post("/enrollment/start", controller.enrollmentStart);
  router.post("/enrollment/verify", controller.enrollmentVerify);
  return router;
}
