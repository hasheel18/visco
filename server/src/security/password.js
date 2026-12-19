import { randomBytes } from "node:crypto";

import { hash, verify } from "@node-rs/argon2";

const MIN_PASSWORD_LENGTH = 15;
const SALT_BYTES = 16;
const OUTPUT_BYTES = 32;
const MEMORY_COST_KIB = 65536;
const TIME_COST = 3;
const PARALLELISM = 1;
const ARGON2ID = 2;

const options = Object.freeze({
  algorithm: ARGON2ID,
  memoryCost: MEMORY_COST_KIB,
  timeCost: TIME_COST,
  parallelism: PARALLELISM,
  outputLen: OUTPUT_BYTES,
});

export function assertPasswordPolicy(password) {
  if (typeof password !== "string" || password.length < MIN_PASSWORD_LENGTH) {
    throw new Error("Password must be at least 15 characters.");
  }
  return password;
}

export async function hashPassword(password) {
  assertPasswordPolicy(password);
  const salt = randomBytes(SALT_BYTES);
  return hash(password, { ...options, salt });
}

export async function verifyPassword(hashValue, password) {
  if (typeof hashValue !== "string" || typeof password !== "string") {
    return false;
  }
  try {
    return await verify(hashValue, password);
  } catch {
    return false;
  }
}
