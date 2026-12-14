import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { loadDbConfig } from "../../src/config/index.js";

function baseEnv(overrides = {}) {
  return {
    NODE_ENV: "development",
    DB_HOST: "127.0.0.1",
    DB_PORT: "3306",
    DB_NAME: "visco_dev",
    DB_USER: "visco_app",
    DB_PASSWORD: "local-only-placeholder",
    ...overrides,
  };
}

describe("loadDbConfig", () => {
  it("returns a frozen, validated runtime configuration", () => {
    const config = loadDbConfig(baseEnv());

    assert.equal(Object.isFrozen(config), true);
    assert.equal(config.host, "127.0.0.1");
    assert.equal(config.port, 3306);
    assert.equal(config.user, "visco_app");
    assert.equal(config.password, "local-only-placeholder");
    assert.equal(config.name, "visco_dev");
  });

  it("applies safe defaults for optional values", () => {
    const config = loadDbConfig(baseEnv());

    assert.equal(config.connectionLimit, 10);
    assert.equal(config.connectTimeout, 10000);
    assert.equal(config.ssl, false);
    assert.equal(config.migrationUser, null);
    assert.equal(config.migrationPassword, null);
  });

  it("parses provided migration credentials", () => {
    const config = loadDbConfig(
      baseEnv({
        DB_MIGRATION_USER: "visco_migration",
        DB_MIGRATION_PASSWORD: "local-migration-password",
      }),
    );

    assert.equal(config.migrationUser, "visco_migration");
    assert.equal(config.migrationPassword, "local-migration-password");
  });

  it("rejects an invalid DB_PORT", () => {
    assert.throws(() => loadDbConfig(baseEnv({ DB_PORT: "not-a-port" })), {
      message: /DB_PORT must be an integer between 1 and 65535/,
    });
  });

  it("requires DB_USER and DB_NAME", () => {
    assert.throws(() => loadDbConfig(baseEnv({ DB_NAME: "" })), {
      message: /DB_NAME is required/,
    });
    assert.throws(() => loadDbConfig(baseEnv({ DB_USER: undefined })), {
      message: /DB_USER is required/,
    });
  });

  it("rejects an invalid database name", () => {
    assert.throws(() => loadDbConfig(baseEnv({ DB_NAME: "visco dev" })), {
      message: /DB_NAME may contain only letters, digits, underscores and dollar signs/,
    });
  });

  it("requires a password in production", () => {
    assert.throws(
      () =>
        loadDbConfig(
          baseEnv({ NODE_ENV: "production", DB_PASSWORD: "" }),
        ),
      { message: /DB_PASSWORD is required in production/ },
    );
  });

  it("requires a _test database name when NODE_ENV is test", () => {
    assert.throws(
      () => loadDbConfig(baseEnv({ NODE_ENV: "test" })),
      { message: /DB_NAME must end with _test when NODE_ENV is test/ },
    );

    const config = loadDbConfig(
      baseEnv({ NODE_ENV: "test", DB_NAME: "visco_test" }),
    );
    assert.equal(config.name, "visco_test");
  });

  it("rejects invalid boolean and bound values", () => {
    assert.throws(() => loadDbConfig(baseEnv({ DB_SSL: "yes" })), {
      message: /DB_SSL must be true or false/,
    });
    assert.throws(() => loadDbConfig(baseEnv({ DB_CONNECTION_LIMIT: "0" })), {
      message: /DB_CONNECTION_LIMIT must be an integer between 1 and 100/,
    });
    assert.throws(() => loadDbConfig(baseEnv({ DB_CONNECT_TIMEOUT: "-1" })), {
      message: /DB_CONNECT_TIMEOUT must be an integer between 0 and 300000/,
    });
  });

  it("never includes secret values in error messages", () => {
    const secret = "TOP_SECRET_SHOULD_NOT_APPEAR";
    assert.throws(
      () => loadDbConfig(baseEnv({ DB_PASSWORD: secret, DB_PORT: "bad" })),
      (error) =>
        error instanceof Error &&
        /DB_PORT/.test(error.message) &&
        !error.message.includes(secret),
    );
  });
});
