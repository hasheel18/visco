import { normalizeEmail } from "../security/identifiers.js";

const maxEmailLength = 255;
const maxPasswordLength = 1024;
const maxChallengeLength = 512;
const challengePattern = /^[A-Za-z0-9._~-]{16,}$/;
const totpCodePattern = /^\d{6}$/;

export class ValidationError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "ValidationError";
    this.code = code;
  }
}

function requireObject(body, allowedKeys) {
  if (
    body === undefined ||
    typeof body !== "object" ||
    body === null ||
    Array.isArray(body)
  ) {
    throw new ValidationError("VALIDATION_ERROR", "Request body is invalid.");
  }
  for (const key of Object.keys(body)) {
    if (!allowedKeys.includes(key)) {
      throw new ValidationError("VALIDATION_ERROR", "Request body is invalid.");
    }
  }
  return body;
}

export function validateLogin(body) {
  const value = requireObject(body, ["email", "password"]);
  if (
    typeof value.email !== "string" ||
    value.email.length > maxEmailLength ||
    typeof value.password !== "string" ||
    value.password.length === 0 ||
    value.password.length > maxPasswordLength
  ) {
    throw new ValidationError("VALIDATION_ERROR", "Login payload is invalid.");
  }

  let email;
  try {
    email = normalizeEmail(value.email);
  } catch {
    throw new ValidationError("VALIDATION_ERROR", "Login payload is invalid.");
  }
  if (email.length > maxEmailLength) {
    throw new ValidationError("VALIDATION_ERROR", "Login payload is invalid.");
  }
  return Object.freeze({ email, password: value.password });
}

export function validateTotp(body) {
  const value = requireObject(body, ["challenge", "code"]);
  if (
    typeof value.challenge !== "string" ||
    value.challenge.length > maxChallengeLength ||
    !challengePattern.test(value.challenge) ||
    typeof value.code !== "string" ||
    !totpCodePattern.test(value.code)
  ) {
    throw new ValidationError("VALIDATION_ERROR", "TOTP payload is invalid.");
  }
  return Object.freeze({ challenge: value.challenge, code: value.code });
}

export function validateLogout(body) {
  requireObject(body, []);
  return Object.freeze({});
}

export function validateEnrollmentStart(body) {
  const value = requireObject(body, ["token", "email", "password"]);
  if (
    typeof value.token !== "string" ||
    value.token.length < 16 ||
    value.token.length > 512 ||
    !/^[A-Za-z0-9._~-]+$/.test(value.token) ||
    typeof value.email !== "string" ||
    value.email.length > maxEmailLength ||
    typeof value.password !== "string" ||
    value.password.length === 0 ||
    value.password.length > maxPasswordLength
  ) {
    throw new ValidationError(
      "VALIDATION_ERROR",
      "Enrollment request is invalid.",
    );
  }
  let email;
  try {
    email = normalizeEmail(value.email);
  } catch {
    throw new ValidationError(
      "VALIDATION_ERROR",
      "Enrollment request is invalid.",
    );
  }
  return Object.freeze({ token: value.token, email, password: value.password });
}

export function validateEnrollmentVerify(body) {
  const value = requireObject(body, ["confirmChallenge", "code"]);
  if (
    typeof value.confirmChallenge !== "string" ||
    value.confirmChallenge.length < 16 ||
    value.confirmChallenge.length > maxChallengeLength ||
    !challengePattern.test(value.confirmChallenge) ||
    typeof value.code !== "string" ||
    !totpCodePattern.test(value.code)
  ) {
    throw new ValidationError(
      "VALIDATION_ERROR",
      "Enrollment verification request is invalid.",
    );
  }
  return Object.freeze({
    confirmChallenge: value.confirmChallenge,
    code: value.code,
  });
}
