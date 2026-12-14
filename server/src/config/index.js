import path from "node:path";
import { fileURLToPath } from "node:url";

const allowedEnvironments = new Set(["development", "production", "test"]);
const jsonBodyLimitPattern = /^\d+(kb|mb)$/i;
const dbNamePattern = /^[A-Za-z0-9_$]+$/;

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

function parsePort(value, label = "PORT") {
  const port = Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`${label} must be an integer between 1 and 65535.`);
  }
  return port;
}

function parseHost(value, label = "HOST") {
  const host = String(value).trim();
  if (!host) {
    throw new Error(`${label} must not be empty.`);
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

function readRequired(name, env) {
  const value = env[name];
  if (value === undefined || String(value).trim() === "") {
    throw new Error(`${name} is required.`);
  }
  return String(value);
}

function readOptional(name, env) {
  const value = env[name];
  return value === undefined || String(value).trim() === ""
    ? null
    : String(value);
}

function parseBoundedInteger(name, value, min, max) {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < min || parsed > max) {
    throw new Error(`${name} must be an integer between ${min} and ${max}.`);
  }
  return parsed;
}

function parseBoolean(name, value) {
  const normalized = String(value).trim().toLowerCase();
  if (normalized === "true") {
    return true;
  }
  if (normalized === "false") {
    return false;
  }
  throw new Error(`${name} must be true or false.`);
}

function parseDbName(value) {
  const name = String(value).trim();
  if (!dbNamePattern.test(name)) {
    throw new Error(
      "DB_NAME may contain only letters, digits, underscores and dollar signs.",
    );
  }
  return name;
}

export function loadDbConfig(env = process.env) {
  const environment = parseEnvironment(
    readEnvironment("NODE_ENV", "development", env),
  );
  const name = parseDbName(readRequired("DB_NAME", env));

  if (environment === "test" && !/_test$/i.test(name)) {
    throw new Error("DB_NAME must end with _test when NODE_ENV is test.");
  }

  const password = readEnvironment("DB_PASSWORD", "", env);
  if (environment === "production" && String(password).trim() === "") {
    throw new Error("DB_PASSWORD is required in production.");
  }

  return Object.freeze({
    host: parseHost(readEnvironment("DB_HOST", "127.0.0.1", env), "DB_HOST"),
    port: parsePort(readEnvironment("DB_PORT", "3306", env), "DB_PORT"),
    user: readRequired("DB_USER", env),
    password: String(password),
    name,
    connectionLimit: parseBoundedInteger(
      "DB_CONNECTION_LIMIT",
      readEnvironment("DB_CONNECTION_LIMIT", "10", env),
      1,
      100,
    ),
    connectTimeout: parseBoundedInteger(
      "DB_CONNECT_TIMEOUT",
      readEnvironment("DB_CONNECT_TIMEOUT", "10000", env),
      0,
      300000,
    ),
    ssl: parseBoolean("DB_SSL", readEnvironment("DB_SSL", "false", env)),
    migrationUser: readOptional("DB_MIGRATION_USER", env),
    migrationPassword: readOptional("DB_MIGRATION_PASSWORD", env),
  });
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
