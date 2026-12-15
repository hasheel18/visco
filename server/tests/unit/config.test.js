import assert from "node:assert/strict";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import { loadConfig } from "../../src/config/index.js";

const repoRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../..",
);
const expectedBuildDirectory = path.join(repoRoot, "client", "build");

function baseEnv(overrides = {}) {
  return {
    NODE_ENV: "development",
    HOST: "127.0.0.1",
    PORT: "3001",
    JSON_BODY_LIMIT: "100kb",
    ...overrides,
  };
}

describe("loadConfig", () => {
  it("returns a frozen config with validated defaults", () => {
    const config = loadConfig(baseEnv());

    assert.equal(Object.isFrozen(config), true);
    assert.equal(config.environment, "development");
    assert.equal(config.host, "127.0.0.1");
    assert.equal(config.port, 3001);
    assert.equal(config.serviceName, "visco");
    assert.equal(config.jsonBodyLimit, "100kb");
    assert.equal(
      path.resolve(config.clientBuildDirectory),
      expectedBuildDirectory,
    );
    assert.equal(
      config.clientAssetsDirectory,
      path.join(config.clientBuildDirectory, "client"),
    );
    assert.equal(
      config.serverBuildPath,
      path.join(config.clientBuildDirectory, "server", "index.js"),
    );
  });

  it("accepts explicit values and normalizes environment and body limit", () => {
    const config = loadConfig(
      baseEnv({
        NODE_ENV: "PRODUCTION",
        HOST: "0.0.0.0",
        PORT: "3020",
        JSON_BODY_LIMIT: "2MB",
      }),
    );

    assert.equal(config.environment, "production");
    assert.equal(config.host, "0.0.0.0");
    assert.equal(config.port, 3020);
    assert.equal(config.jsonBodyLimit, "2mb");
  });

  it("falls back when optional values are empty strings", () => {
    const config = loadConfig(
      baseEnv({
        NODE_ENV: "",
        HOST: "",
        PORT: "",
        JSON_BODY_LIMIT: "",
      }),
    );

    assert.equal(config.environment, "development");
    assert.equal(config.host, "127.0.0.1");
    assert.equal(config.port, 3001);
    assert.equal(config.jsonBodyLimit, "100kb");
  });

  it("rejects an unsupported NODE_ENV", () => {
    assert.throws(() => loadConfig(baseEnv({ NODE_ENV: "staging" })), {
      message: /NODE_ENV must be development, production or test/,
    });
  });

  it("rejects invalid PORT values", () => {
    for (const value of ["0", "70000", "abc", "3001.5"]) {
      assert.throws(() => loadConfig(baseEnv({ PORT: value })), {
        message: /PORT must be an integer between 1 and 65535/,
      });
    }
  });

  it("rejects an empty HOST", () => {
    assert.throws(() => loadConfig(baseEnv({ HOST: "   " })), {
      message: /HOST must not be empty/,
    });
  });

  it("rejects invalid JSON_BODY_LIMIT values", () => {
    for (const value of ["100", "1gb", "kb"]) {
      assert.throws(() => loadConfig(baseEnv({ JSON_BODY_LIMIT: value })), {
        message: /JSON_BODY_LIMIT must be a size such as 100kb or 1mb/,
      });
    }
  });
});
