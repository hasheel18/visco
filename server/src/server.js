import { access } from "node:fs/promises";
import { pathToFileURL } from "node:url";

import { createApp } from "./app.js";
import { createAuthStack, loadAuthEnabled } from "./config/auth.js";
import { createCatalogueStack } from "./config/catalogue.js";
import { loadConfig } from "./config/index.js";
import { dbPool } from "./db/pool.js";

async function loadServerBuild(config) {
  try {
    await access(config.serverBuildPath);
  } catch {
    throw new Error(
      "React Router server build is missing. Run the client build first.",
    );
  }

  let buildModule;
  try {
    buildModule = await import(pathToFileURL(config.serverBuildPath).href);
  } catch {
    throw new Error("Unable to load the React Router server build.");
  }

  // The build manifest stores a Windows-style relative asset path; replace it
  // with an absolute path so the process can start from any working directory.
  return {
    ...buildModule,
    assetsBuildDirectory: config.clientAssetsDirectory,
    publicPath: buildModule.publicPath ?? "/",
  };
}

export async function startServer(config = loadConfig()) {
  const authStack = loadAuthEnabled(process.env)
    ? createAuthStack({ env: process.env })
    : null;
  const catalogueStack = authStack
    ? createCatalogueStack({ env: process.env, csrf: authStack.csrf })
    : null;
  const build =
    config.environment === "production" ? await loadServerBuild(config) : null;
  const app = createApp({
    config,
    build,
    security: authStack?.security,
    session: authStack?.sessionMiddleware,
    csrf: authStack?.csrfMiddleware,
    authRouter: authStack?.authRouter,
    adminRouter: catalogueStack?.router,
  });
  const server = app.listen(config.port, config.host, () => {
    console.log(
      `[visco-server] ${config.environment} listening on http://${config.host}:${config.port}`,
    );
  });

  server.on("error", (error) => {
    console.error("[visco-server] startup error:", error.message);
    process.exitCode = 1;
  });

  async function shutdown(signal = "manual") {
    console.log(`[visco-server] ${signal} received; shutting down.`);
    await new Promise((resolve, reject) => {
      server.close((error) => {
        if (error) {
          console.error("[visco-server] shutdown error:", error.message);
          reject(error);
          return;
        }
        resolve();
      });
    });
    await dbPool.closePool();
    console.log("[visco-server] shutdown complete.");
  }

  return { server, shutdown };
}

async function main() {
  const { shutdown } = await startServer();

  process.once("SIGTERM", () => {
    void shutdown("SIGTERM");
  });
  process.once("SIGINT", () => {
    void shutdown("SIGINT");
  });
}

const invokedDirectly =
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (invokedDirectly) {
  main().catch((error) => {
    console.error("[visco-server] startup failed:", error.message);
    process.exit(1);
  });
}
