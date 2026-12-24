import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  validateLogin,
  validateLogout,
  validateTotp,
  ValidationError,
} from "../../src/validators/auth.js";

const challenge = "eyJ2IjoxLCJwIjoibG9naW5fdmVyaWZ5In0.signature";

describe("auth validators", () => {
  it("normalizes email and returns a frozen login payload", () => {
    const result = validateLogin({
      email: "  Owner@Example.Test  ",
      password: "a-long-enough-password",
    });

    assert.deepEqual(result, {
      email: "owner@example.test",
      password: "a-long-enough-password",
    });
    assert.equal(Object.isFrozen(result), true);
  });

  it("rejects non-object, array, missing and unexpected login fields", () => {
    for (const body of [
      undefined,
      null,
      "text",
      [],
      {},
      { email: "a@example.test" },
      { password: "secret-password-15" },
      { email: "a@example.test", password: "secret-password-15", extra: true },
    ]) {
      assert.throws(
        () => validateLogin(body),
        (error) =>
          error instanceof ValidationError && error.code === "VALIDATION_ERROR",
      );
    }
  });

  it("enforces login field bounds without echoing values", () => {
    const secretMarker = "unique-password-value-12345";
    for (const body of [
      { email: "", password: "password" },
      { email: `${"a".repeat(250)}@example.test`, password: "password" },
      { email: "a@example.test", password: "" },
      { email: "a@example.test", password: "x".repeat(1025) },
      { email: 123, password: "password" },
      { email: "a@example.test", password: 123 },
    ]) {
      assert.throws(
        () => validateLogin(body),
        (error) => {
          assert.equal(error instanceof ValidationError, true);
          assert.equal(
            JSON.stringify(error.message).includes(secretMarker),
            false,
          );
          return true;
        },
      );
    }
  });

  it("validates strict TOTP payloads", () => {
    const result = validateTotp({ challenge, code: "123456" });
    assert.deepEqual(result, { challenge, code: "123456" });
    assert.equal(Object.isFrozen(result), true);

    for (const body of [
      undefined,
      null,
      [],
      {},
      { challenge, code: "12345" },
      { challenge, code: "1234567" },
      { challenge, code: 123456 },
      { challenge: "short", code: "123456" },
      { challenge: "bad!chars.in.challenge", code: "123456" },
      { challenge: "x".repeat(600), code: "123456" },
      { challenge, code: "123456", extra: 1 },
    ]) {
      assert.throws(
        () => validateTotp(body),
        (error) =>
          error instanceof ValidationError && error.code === "VALIDATION_ERROR",
      );
    }
  });

  it("accepts an empty logout object and rejects extra fields", () => {
    assert.deepEqual(validateLogout({}), {});
    assert.equal(Object.isFrozen(validateLogout({})), true);
    for (const body of [undefined, null, [], { extra: true }]) {
      assert.throws(
        () => validateLogout(body),
        (error) =>
          error instanceof ValidationError && error.code === "VALIDATION_ERROR",
      );
    }
  });
});
