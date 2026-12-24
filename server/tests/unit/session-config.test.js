import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { loadSecurityConfig } from "../../src/config/security.js";
import {
  ABSOLUTE_LIFETIME_MS,
  CHALLENGE_LIFETIME_MS,
  INACTIVITY_TIMEOUT_MS,
  SESSION_COOKIE_MAX_LENGTH,
  SESSION_COOKIE_NAME,
  buildCookieOptions,
} from "../../src/config/session.js";

const key = Buffer.alloc(32, 1).toString("base64");

function productionEnv(overrides = {}) {
  return {
    NODE_ENV: "production",
    PUBLIC_ORIGIN: "https://visco.example",
    TOTP_ENCRYPTION_KEY: key,
    CHALLENGE_KEY: key,
    THROTTLE_KEY: key,
    ...overrides,
  };
}

describe("session configuration", () => {
  it("uses the approved names, limits and lifetimes", () => {
    assert.equal(SESSION_COOKIE_NAME, "visco_session");
    assert.equal(INACTIVITY_TIMEOUT_MS, 30 * 60 * 1000);
    assert.equal(ABSOLUTE_LIFETIME_MS, 12 * 60 * 60 * 1000);
    assert.equal(CHALLENGE_LIFETIME_MS, 5 * 60 * 1000);
    assert.equal(SESSION_COOKIE_MAX_LENGTH, 512);
  });

  it("builds non-production cookie options with safe defaults", () => {
    const options = buildCookieOptions({
      environment: "development",
      publicOrigin: "http://127.0.0.1:5173",
    });

    assert.deepEqual(options, {
      path: "/",
      httpOnly: true,
      sameSite: "lax",
      secure: false,
    });
    assert.equal(Object.isFrozen(options), true);
    assert.deepEqual(
      buildCookieOptions({
        environment: "test",
        publicOrigin: "http://127.0.0.1:5173",
      }),
      options,
    );
  });

  it("requires Secure cookies in production and an https PUBLIC_ORIGIN", () => {
    const options = buildCookieOptions({
      environment: "production",
      publicOrigin: "https://visco.example",
    });

    assert.equal(options.secure, true);
    assert.equal(options.httpOnly, true);
    assert.equal(options.sameSite, "lax");
    assert.throws(
      () =>
        buildCookieOptions({
          environment: "production",
          publicOrigin: "http://visco.example",
        }),
      { message: "Secure sessions require an https PUBLIC_ORIGIN." },
    );
  });

  it("derives Secure from the validated G2 security configuration", () => {
    const production = buildCookieOptions(loadSecurityConfig(productionEnv()));
    const test = buildCookieOptions(loadSecurityConfig({ NODE_ENV: "test" }));

    assert.equal(production.secure, true);
    assert.equal(production.httpOnly, true);
    assert.equal(production.sameSite, "lax");
    assert.equal(production.path, "/");
    assert.equal(test.secure, false);
  });

  it("never falls back to development defaults without a validated origin", () => {
    assert.throws(() => buildCookieOptions({}), {
      message: "Validated PUBLIC_ORIGIN is required for session cookies.",
    });
    assert.throws(() => buildCookieOptions({ environment: "production" }), {
      message: "Validated PUBLIC_ORIGIN is required for session cookies.",
    });
    assert.throws(
      () =>
        loadSecurityConfig(
          productionEnv({ PUBLIC_ORIGIN: "http://visco.example" }),
        ),
      (error) => error.message.includes("PUBLIC_ORIGIN"),
    );
  });

  it("does not place secrets in cookie options", () => {
    const serialized = JSON.stringify(
      buildCookieOptions({
        environment: "production",
        publicOrigin: "https://visco.example",
      }),
    );
    assert.equal(serialized.includes("KEY"), false);
  });
});
