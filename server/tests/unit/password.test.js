import assert from "node:assert/strict";
import { parseOptions } from "@node-rs/argon2";
import { describe, it } from "node:test";

import {
  assertPasswordPolicy,
  hashPassword,
  verifyPassword,
} from "../../src/security/password.js";

const validPassword = "abcdefghijklmno";

describe("password primitives", () => {
  it("enforces the minimum password length without echoing the value", () => {
    assert.throws(() => assertPasswordPolicy("short"), {
      message: "Password must be at least 15 characters.",
    });
    assert.equal(assertPasswordPolicy(validPassword), validPassword);
  });

  it("hashes with the approved Argon2id parameters", async () => {
    const hashed = await hashPassword(validPassword);
    const parsed = parseOptions(hashed);

    assert.equal(hashed.startsWith("$argon2id$"), true);
    assert.equal(parsed.algorithm, 2);
    assert.equal(parsed.memoryCost, 65536);
    assert.equal(parsed.timeCost, 3);
    assert.equal(parsed.parallelism, 1);
    assert.equal(parsed.outputLen, 32);
    assert.equal(parsed.saltLen, 16);
    assert.equal(hashed.includes(validPassword), false);
  });

  it("verifies correct and incorrect passwords safely", async () => {
    const hashed = await hashPassword(validPassword);

    assert.equal(await verifyPassword(hashed, validPassword), true);
    assert.equal(await verifyPassword(hashed, "wrong-password-value"), false);
    assert.equal(await verifyPassword("not-a-hash", validPassword), false);
    assert.equal(await verifyPassword(hashed, 123), false);
  });
});
