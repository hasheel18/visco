import path from "node:path";
import { fileURLToPath } from "node:url";

const allowedEnvironments = new Set(["development", "production", "test"]);
const jsonBodyLimitPattern = /^\d+(kb|mb)$/i;

function readEnvironment(name, fallback, env) {
  const value = env[name];
  return value === undefined || value === "" ? fallback : value;
}

function parseEnvironment(value) {
  const environment = String(value).toLowerCase();
  if (!allowedEnvironments.has(environment)) {
    throw new Error("NODE_ENV must be development, production or test.");
  }
  return environment;
}

function parsePort(value) {
  const port = Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("PORT must be an integer between 1 and 65535.");
  }
  return port;
}

function parseHost(value) {
  const host = String(value).trim();
  if (!host) {
    throw new Error("HOST must not be empty.");
  }
  return host;
}

function parseJsonBodyLimit(value) {
  const limit = String(value).trim().toLowerCase();
  if (!jsonBodyLimitPattern.test(limit)) {
    throw new Error("JSON_BODY_LIMIT must be a size such as 100kb or 1mb.");
  }
  return limit;
}

export function loadConfig(env = process.env) {
  const clientBuildDirectory = fileURLToPath(
    new URL("../../../client/build/", import.meta.url),
  );

  return Object.freeze({
    environment: parseEnvironment(
      readEnvironment("NODE_ENV", "development", env),
    ),
    host: parseHost(readEnvironment("HOST", "127.0.0.1", env)),
    port: parsePort(readEnvironment("PORT", "3001", env)),
    serviceName: "visco",
    jsonBodyLimit: parseJsonBodyLimit(
      readEnvironment("JSON_BODY_LIMIT", "100kb", env),
    ),
    clientBuildDirectory,
    clientAssetsDirectory: path.join(clientBuildDirectory, "client"),
    serverBuildPath: path.join(clientBuildDirectory, "server", "index.js"),
  });
}
