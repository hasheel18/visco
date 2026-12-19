import { isIP } from "node:net";

const allowedEnvironments = new Set(["development", "production", "test"]);
const base64Pattern =
  /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;
const developmentOrigin = "http://127.0.0.1:5173";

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

function readSuppliedValue(name, env) {
  const value = env[name];
  if (value === undefined || String(value).trim() === "") {
    return null;
  }
  return String(value);
}

function parseKey(name, env, environment) {
  const value = readSuppliedValue(name, env);
  if (value === null) {
    if (environment === "production") {
      throw new Error(`${name} is required in production.`);
    }
    return null;
  }
  if (!base64Pattern.test(value)) {
    throw new Error(`${name} must be canonical base64.`);
  }
  const decoded = Buffer.from(value, "base64");
  if (decoded.length !== 32) {
    throw new Error(`${name} must decode to exactly 32 bytes.`);
  }
  if (decoded.toString("base64") !== value) {
    throw new Error(`${name} must be canonical base64.`);
  }
  return decoded;
}

function parsePublicOrigin(value, environment) {
  const supplied =
    value === undefined || String(value).trim() === ""
      ? null
      : String(value).trim();

  if (supplied === null) {
    if (environment === "production") {
      throw new Error("PUBLIC_ORIGIN is required in production.");
    }
    return developmentOrigin;
  }

  let origin;
  try {
    origin = new URL(supplied);
  } catch {
    throw new Error("PUBLIC_ORIGIN must be a valid absolute URL.");
  }

  if (origin.protocol !== "http:" && origin.protocol !== "https:") {
    throw new Error("PUBLIC_ORIGIN must use http or https.");
  }
  if (environment === "production" && origin.protocol !== "https:") {
    throw new Error("PUBLIC_ORIGIN must use https in production.");
  }
  if (origin.username || origin.password) {
    throw new Error("PUBLIC_ORIGIN must not include credentials.");
  }
  if (origin.pathname !== "/") {
    throw new Error("PUBLIC_ORIGIN must be an origin without a path.");
  }
  if (origin.search || origin.hash) {
    throw new Error("PUBLIC_ORIGIN must not include a query or fragment.");
  }

  return origin.origin;
}

function parseCidrEntry(entry) {
  const parts = entry.split("/");
  if (parts.length > 2) {
    return false;
  }
  const address = parts[0];
  const version = isIP(address);
  if (version === 0) {
    return false;
  }
  if (parts.length === 1) {
    return true;
  }

  const prefix = parts[1];
  if (!/^\d+$/.test(prefix)) {
    return false;
  }
  const bits = Number(prefix);
  const maximum = version === 4 ? 32 : 128;
  return (
    Number.isSafeInteger(bits) &&
    bits >= 0 &&
    bits <= maximum &&
    String(bits) === prefix
  );
}

function parseTrustProxy(value) {
  const raw =
    value === undefined || String(value).trim() === ""
      ? "false"
      : String(value).trim();
  const normalized = raw.toLowerCase();

  if (normalized === "false") {
    return false;
  }
  if (normalized === "true") {
    throw new Error(
      "TRUST_PROXY must be false, a hop count, or IP/CIDR entries.",
    );
  }
  if (/^\d+$/.test(raw)) {
    const hops = Number(raw);
    if (!Number.isSafeInteger(hops) || hops < 0) {
      throw new Error("TRUST_PROXY hop count must be a non-negative integer.");
    }
    return hops;
  }
  if (/\s/.test(raw)) {
    throw new Error("TRUST_PROXY IP/CIDR entries must not contain whitespace.");
  }

  const entries = raw.split(",");
  for (const entry of entries) {
    if (!entry || !parseCidrEntry(entry)) {
      throw new Error(
        "TRUST_PROXY must contain only valid IP or CIDR entries.",
      );
    }
  }
  return entries.join(",");
}

export function loadSecurityConfig(env = process.env) {
  const environment = parseEnvironment(
    readEnvironment("NODE_ENV", "development", env),
  );
  const totpEncryptionKey = parseKey("TOTP_ENCRYPTION_KEY", env, environment);
  const challengeKey = parseKey("CHALLENGE_KEY", env, environment);
  const throttleKey = parseKey("THROTTLE_KEY", env, environment);

  const copyKey = (key) => (key === null ? null : Buffer.from(key));

  return Object.freeze({
    get totpEncryptionKey() {
      return copyKey(totpEncryptionKey);
    },
    get challengeKey() {
      return copyKey(challengeKey);
    },
    get throttleKey() {
      return copyKey(throttleKey);
    },
    publicOrigin: parsePublicOrigin(env.PUBLIC_ORIGIN, environment),
    trustProxy: parseTrustProxy(env.TRUST_PROXY),
  });
}
