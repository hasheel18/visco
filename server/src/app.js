import path from "node:path";

import { createRequestHandler } from "@react-router/express";
import express from "express";

import { loadMediaConfig } from "./config/media.js";
import { loadSecurityConfig } from "./config/security.js";
import { createHealthController } from "./controllers/health.js";
import {
  apiNotFoundHandler,
  errorHandler,
  notFoundHandler,
} from "./middleware/errors.js";
import { createApiRouter } from "./routes/api.js";

function toExpressPath(publicPath) {
  const value = String(publicPath ?? "/");
  const normalized = value.startsWith("/") ? value : `/${value}`;
  return normalized.length > 1 ? normalized.replace(/\/+$/, "") : "/";
}

export function createApp({
  config,
  build = null,
  security = loadSecurityConfig(),
  session = null,
  csrf = null,
  authRouter = null,
  adminRouter = null,
  mediaConfig = loadMediaConfig(),
}) {
  const app = express();
  app.disable("x-powered-by");
  app.locals.config = config;
  app.set("trust proxy", security.trustProxy);
  app.locals.publicOrigin = security.publicOrigin;

  // Optional, injected by the auth slice; existing callers are unchanged.
  // Mounted after trust proxy and before API/SSR so both see the same session.
  if (typeof session === "function") {
    app.use(session);
  }

  // CSRF runs before express.json so invalid Content-Type returns our safe
  // 403 CONTENT_TYPE_INVALID instead of Express 5's generic 415.
  if (typeof csrf === "function") {
    app.use("/api/v1/auth", csrf);
    app.use("/api/v1/admin", csrf);
  }

  // Image uploads use a larger JSON body limit than ordinary catalogue APIs;
  // every other request keeps the validated global limit.
  if (mediaConfig) {
    app.use("/api/v1/admin/equipment/:id/images", (request, response, next) =>
      request.method === "POST"
        ? express.json({ limit: mediaConfig.uploadBodyLimit })(
            request,
            response,
            next,
          )
        : next(),
    );
  }

  // Scoped to /api so React Router actions keep their raw request stream.
  app.use("/api", express.json({ limit: config.jsonBodyLimit }));

  const healthController = createHealthController(config);
  app.use(
    "/api",
    createApiRouter({ healthController, authRouter, adminRouter }),
  );
  app.use("/api", apiNotFoundHandler);

  if (build) {
    const publicPath = toExpressPath(build.publicPath);
    const assetsPath = publicPath === "/" ? "/assets" : `${publicPath}/assets`;

    app.use(
      assetsPath,
      express.static(path.join(build.assetsBuildDirectory, "assets"), {
        immutable: true,
        maxAge: "1y",
      }),
    );
    app.use(
      publicPath,
      express.static(build.assetsBuildDirectory, {
        index: false,
        maxAge: "1h",
      }),
    );
    app.use(
      "/.well-known",
      express.static(path.join(build.assetsBuildDirectory, ".well-known")),
    );

    app.all(
      "/{*splat}",
      createRequestHandler({ build, mode: config.environment }),
    );
  } else {
    app.use(notFoundHandler);
  }

  app.use(errorHandler);
  return app;
}
