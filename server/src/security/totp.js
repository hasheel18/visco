import { generate, generateSecret, generateURI, verify } from "otplib";

const PERIOD_SECONDS = 30;
const WINDOW_STEPS = 1;
const WINDOW_SECONDS = PERIOD_SECONDS * WINDOW_STEPS;
const codePattern = /^\d{6}$/;

function requireSecret(secret) {
  if (typeof secret !== "string" || secret.trim() === "") {
    throw new Error("TOTP secret must be a non-empty string.");
  }
  return secret.trim();
}

export function generateTotpSecret() {
  return generateSecret();
}

export async function generateTotpCode(secret) {
  return generate({ secret: requireSecret(secret), period: PERIOD_SECONDS });
}

export async function verifyTotpCode({ secret, code, window = WINDOW_STEPS }) {
  if (window !== WINDOW_STEPS) {
    throw new Error("TOTP window must be one time step.");
  }
  const normalizedSecret = requireSecret(secret);
  if (typeof code !== "string" || !codePattern.test(code)) {
    return false;
  }

  const result = await verify({
    secret: normalizedSecret,
    token: code,
    period: PERIOD_SECONDS,
    epochTolerance: WINDOW_SECONDS,
  });
  return result.valid === true;
}

export function buildOtpauthUri({ issuer = "Visco", accountName, secret }) {
  const normalizedSecret = requireSecret(secret);
  if (typeof accountName !== "string" || accountName.trim() === "") {
    throw new Error("Account name must be a non-empty string.");
  }
  return generateURI({
    issuer,
    label: accountName.trim(),
    secret: normalizedSecret,
  });
}

export function canEnroll(admin) {
  return Boolean(admin) && admin.totp_enrolled_at == null;
}

export function requiresTotp(admin) {
  return Boolean(admin) && admin.totp_enrolled_at != null;
}

export function canChangeFactor({ totpVerifiedAt, currentCodeValid } = {}) {
  return totpVerifiedAt != null && currentCodeValid === true;
}
