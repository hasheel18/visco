import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { createApp } from "../../src/app.js";
import { loadConfig } from "../../src/config/index.js";
import { loadSecurityConfig } from "../../src/config/security.js";

const keyNames = ["TOTP_ENCRYPTION_KEY", "CHALLENGE_KEY", "THROTTLE_KEY"];
const firstKey = Buffer.alloc(32, 7).toString("base64");
const secondKey = Buffer.alloc(32, 8).toString("base64");
const thirdKey = Buffer.alloc(32, 9).toString("base64");

function baseEnv(overrides = {}) {
  return { NODE_ENV: "development", ...overrides };
}

function fullEnv(environment = "development") {
  return {
    NODE_ENV: environment,
    TOTP_ENCRYPTION_KEY: firstKey,
    CHALLENGE_KEY: secondKey,
    THROTTLE_KEY: thirdKey,
    PUBLIC_ORIGIN: "https://example.test",
  };
}

function testConfig() {
  return loadConfig({
    NODE_ENV: "test",
    HOST: "127.0.0.1",
    PORT: "3001",
    JSON_BODY_LIMIT: "100kb",
  });
}

describe("loadSecurityConfig", () => {
  it("returns a frozen development config with safe defaults", () => {
    const config = loadSecurityConfig(baseEnv());

    assert.equal(Object.isFrozen(config), true);
    assert.equal(config.totpEncryptionKey, null);
    assert.equal(config.challengeKey, null);
    assert.equal(config.throttleKey, null);
    assert.equal(config.publicOrigin, "http://127.0.0.1:5173");
    assert.equal(config.trustProxy, false);
  });

  it("uses the same public-origin default in test", () => {
    assert.equal(
      loadSecurityConfig(baseEnv({ NODE_ENV: "test" })).publicOrigin,
      "http://127.0.0.1:5173",
    );
  });

  it("accepts canonical base64 keys decoding to 32 bytes", () => {
    const config = loadSecurityConfig(
      baseEnv({
        TOTP_ENCRYPTION_KEY: firstKey,
        CHALLENGE_KEY: secondKey,
        THROTTLE_KEY: thirdKey,
      }),
    );

    for (const name of keyNames) {
      const property = {
        TOTP_ENCRYPTION_KEY: "totpEncryptionKey",
        CHALLENGE_KEY: "challengeKey",
        THROTTLE_KEY: "throttleKey",
      }[name];
      assert.equal(Buffer.isBuffer(config[property]), true);
      assert.equal(config[property].length, 32);
    }
  });

  it("returns fresh key copies that cannot mutate retained keys", () => {
    const config = loadSecurityConfig(fullEnv());
    const properties = {
      TOTP_ENCRYPTION_KEY: "totpEncryptionKey",
      CHALLENGE_KEY: "challengeKey",
      THROTTLE_KEY: "throttleKey",
    };

    for (const name of keyNames) {
      const property = properties[name];
      const returned = config[property];
      const snapshot = Buffer.from(returned);

      assert.notEqual(returned, config[property]);
      returned[0] = (returned[0] + 1) % 256;
      returned.fill(0, 1);
      assert.equal(config[property].equals(snapshot), true);
    }
  });

  it("rejects malformed, non-canonical and incorrectly padded keys everywhere", () => {
    const invalidValues = [
      "not-base64",
      "AAAA",
      "AAAA=",
      `${firstKey}=`,
      firstKey.replace(/=$/, ""),
    ];

    for (const environment of ["development", "test", "production"]) {
      for (const name of keyNames) {
        for (const value of invalidValues) {
          const env = fullEnv(environment);
          env[name] = value;
          assert.throws(
            () => loadSecurityConfig(env),
            (error) => {
              assert.equal(error.message.includes(name), true);
              assert.equal(error.message.includes(value), false);
              return true;
            },
          );
        }
      }
    }
  });

  it("rejects keys of the wrong decoded length", () => {
    const shortKey = Buffer.alloc(16, 1).toString("base64");
    for (const environment of ["development", "production"]) {
      const env = fullEnv(environment);
      env.TOTP_ENCRYPTION_KEY = shortKey;
      assert.throws(() => loadSecurityConfig(env), {
        message: /TOTP_ENCRYPTION_KEY must decode to exactly 32 bytes/,
      });
    }
  });

  it("requires every key in production", () => {
    for (const name of keyNames) {
      const env = fullEnv("production");
      delete env[name];
      assert.throws(() => loadSecurityConfig(env), {
        message: new RegExp(`${name} is required in production`),
      });
    }
  });

  it("normalizes PUBLIC_ORIGIN and defaults to the development origin", () => {
    const config = loadSecurityConfig(
      baseEnv({ PUBLIC_ORIGIN: "http://127.0.0.1:5173/" }),
    );
    assert.equal(config.publicOrigin, "http://127.0.0.1:5173");
  });

  it("requires an explicit HTTPS origin in production", () => {
    const missing = fullEnv("production");
    delete missing.PUBLIC_ORIGIN;
    assert.throws(() => loadSecurityConfig(missing), {
      message: /PUBLIC_ORIGIN is required in production/,
    });

    assert.throws(
      () =>
        loadSecurityConfig({
          ...fullEnv("production"),
          PUBLIC_ORIGIN: "http://example.test",
        }),
      { message: /PUBLIC_ORIGIN must use https in production/ },
    );

    assert.equal(
      loadSecurityConfig({
        ...fullEnv("production"),
        PUBLIC_ORIGIN: "https://example.test:443/",
      }).publicOrigin,
      "https://example.test",
    );
  });

  it("rejects malformed origins, credentials, paths, queries and fragments", () => {
    const invalidOrigins = [
      "not a url",
      "mailto:user@example.test",
      "https://user:pass@example.test",
      "https://example.test/path",
      "https://example.test?x=1",
      "https://example.test/#fragment",
    ];

    for (const value of invalidOrigins) {
      assert.throws(
        () => loadSecurityConfig(baseEnv({ PUBLIC_ORIGIN: value })),
        (error) => {
          assert.equal(error.message.includes("PUBLIC_ORIGIN"), true);
          assert.equal(error.message.includes(value), false);
          return true;
        },
      );
    }
  });

  it("defaults TRUST_PROXY to false and accepts hop counts", () => {
    assert.equal(loadSecurityConfig(baseEnv()).trustProxy, false);
    assert.equal(
      loadSecurityConfig(baseEnv({ TRUST_PROXY: "0" })).trustProxy,
      0,
    );
    assert.equal(
      loadSecurityConfig(baseEnv({ TRUST_PROXY: "3" })).trustProxy,
      3,
    );
  });

  it("rejects true and ambiguous TRUST_PROXY values", () => {
    for (const value of ["true", "TRUE", "-1", "1.5", "abc", "1e2"]) {
      assert.throws(
        () => loadSecurityConfig(baseEnv({ TRUST_PROXY: value })),
        (error) => {
          assert.equal(error.message.includes("TRUST_PROXY"), true);
          return true;
        },
      );
    }
  });

  it("accepts validated IP and CIDR TRUST_PROXY entries", () => {
    const ipv4 = "192.0.2.0/24";
    const ipv6 = "2001:db8::/32";

    assert.equal(
      loadSecurityConfig(baseEnv({ TRUST_PROXY: "192.0.2.1" })).trustProxy,
      "192.0.2.1",
    );
    assert.equal(
      loadSecurityConfig(baseEnv({ TRUST_PROXY: "2001:db8::1" })).trustProxy,
      "2001:db8::1",
    );
    assert.equal(
      loadSecurityConfig(baseEnv({ TRUST_PROXY: `${ipv4},${ipv6}` }))
        .trustProxy,
      `${ipv4},${ipv6}`,
    );
  });

  it("rejects invalid IP, CIDR and whitespace TRUST_PROXY entries", () => {
    const invalidValues = [
      "192.0.2.0/33",
      "2001:db8::/129",
      "192.0.2.0/abc",
      "192.0.2.0/024",
      "192.0.2.0/24/8",
      "192.0.2.1,,2001:db8::1",
      "192.0.2.0/24, 2001:db8::/32",
    ];

    for (const value of invalidValues) {
      assert.throws(
        () => loadSecurityConfig(baseEnv({ TRUST_PROXY: value })),
        (error) => {
          assert.equal(error.message.includes("TRUST_PROXY"), true);
          return true;
        },
      );
    }
  });
});

describe("createApp security integration", () => {
  it("preserves existing callers", () => {
    const app = createApp({ config: testConfig() });

    assert.equal(app.get("trust proxy"), false);
    assert.equal(app.locals.publicOrigin, "http://127.0.0.1:5173");
  });

  it("applies trust proxy without exposing secret keys", () => {
    const security = loadSecurityConfig(
      baseEnv({
        TOTP_ENCRYPTION_KEY: firstKey,
        CHALLENGE_KEY: secondKey,
        THROTTLE_KEY: thirdKey,
        TRUST_PROXY: "192.0.2.0/24",
        PUBLIC_ORIGIN: "http://127.0.0.1:5173/",
      }),
    );
    const config = testConfig();
    const app = createApp({ config, security });
    const locals = JSON.stringify(app.locals);

    assert.equal(app.get("trust proxy"), "192.0.2.0/24");
    assert.equal(app.locals.publicOrigin, "http://127.0.0.1:5173");
    assert.equal(app.locals.config, config);
    assert.equal(locals.includes(firstKey), false);
    assert.equal(locals.includes(secondKey), false);
    assert.equal(locals.includes(thirdKey), false);
  });
});
