import { createHmac } from "node:crypto";

import {
  accountIdentifier,
  canonicalIp,
  ipIdentifier,
  normalizeEmail,
} from "../security/identifiers.js";
import { hashToken } from "../security/tokens.js";

export const MAX_FAILED_ATTEMPTS = 5;
export const WINDOW_MS = 15 * 60 * 1000;
export const LOCKOUT_MS = 15 * 60 * 1000;

export class ThrottleError extends Error {
  constructor(code, message, retryAfterSeconds = 0) {
    super(message);
    this.name = "ThrottleError";
    this.code = code;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

function requireKey(value) {
  if (!Buffer.isBuffer(value) || value.length !== 32) {
    throw new ThrottleError(
      "SECURITY_CONFIG",
      "THROTTLE_KEY must be a 32-byte key.",
    );
  }
  return value;
}

function requireSubject(value) {
  if (
    !value ||
    !["account", "ip"].includes(value.subjectType) ||
    typeof value.subjectHash !== "string" ||
    !/^[0-9a-f]{64}$/.test(value.subjectHash)
  ) {
    throw new Error("Throttle subject is invalid.");
  }
  return value;
}

function keyOf(subject) {
  return `${subject.subjectType}:${subject.subjectHash}`;
}

/**
 * Login uses the G3 identifier primitives. TOTP uses distinct HMAC namespaces
 * under the same key so TOTP failures never lock out password login.
 */
export function createAuthThrottle({
  repository,
  security,
  now = () => new Date(),
} = {}) {
  if (
    !repository ||
    typeof repository.getSubjects !== "function" ||
    typeof repository.recordFailures !== "function" ||
    typeof repository.resetOnSuccess !== "function"
  ) {
    throw new Error("An auth login attempts repository is required.");
  }
  const throttleKey = requireKey(security?.throttleKey);

  function currentNow() {
    const value = now();
    const date = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(date.getTime())) {
      throw new ThrottleError("CLOCK", "Throttle clock is invalid.");
    }
    return date;
  }

  function hmacSubject(subjectType, domain, value) {
    return {
      subjectType,
      subjectHash: createHmac("sha256", throttleKey)
        .update(`${domain}:${value}`)
        .digest("hex"),
    };
  }

  function subjectsForLogin({ email, ip } = {}) {
    const normalizedEmail = normalizeEmail(email);
    return [
      {
        subjectType: "account",
        subjectHash: accountIdentifier(normalizedEmail, throttleKey),
      },
      {
        subjectType: "ip",
        subjectHash: ipIdentifier(ip, throttleKey),
      },
    ];
  }

  function subjectsForTotp({ email, ip, challenge } = {}) {
    const normalizedEmail = normalizeEmail(email);
    const canonicalAddress = canonicalIp(ip);
    if (typeof challenge !== "string" || challenge.length === 0) {
      throw new Error("Challenge is required for TOTP throttling.");
    }
    return [
      hmacSubject("account", "totp_account", normalizedEmail),
      hmacSubject("account", "totp_challenge", hashToken(challenge)),
      hmacSubject("ip", "totp_ip", canonicalAddress),
    ];
  }

  async function getSnapshot({ subjects, at = currentNow() } = {}) {
    if (!Array.isArray(subjects) || subjects.length === 0) {
      throw new Error("Throttle subjects are required.");
    }
    const atDate = at instanceof Date ? at : new Date(at);
    if (Number.isNaN(atDate.getTime())) {
      throw new ThrottleError("CLOCK", "Throttle clock is invalid.");
    }
    const ordered = subjects.map(requireSubject);
    const rows = await repository.getSubjects({ subjects: ordered });
    const rowsByKey = new Map(rows.map((row) => [keyOf(row), row]));
    let retryAfterSeconds = 0;

    for (const subject of ordered) {
      const row = rowsByKey.get(keyOf(subject));
      if (row && row.lockedUntil !== null && row.lockedUntil > atDate) {
        retryAfterSeconds = Math.max(
          retryAfterSeconds,
          Math.ceil((row.lockedUntil.getTime() - atDate.getTime()) / 1000),
        );
      }
    }
    if (retryAfterSeconds > 0) {
      throw new ThrottleError(
        "RATE_LIMITED",
        "Too many failed attempts.",
        retryAfterSeconds,
      );
    }
    return rows;
  }

  async function recordFailure({ subjects, at = currentNow() } = {}) {
    if (!Array.isArray(subjects) || subjects.length === 0) {
      throw new Error("Throttle subjects are required.");
    }
    return repository.recordFailures({
      subjects: subjects.map(requireSubject),
      at,
      maxFailures: MAX_FAILED_ATTEMPTS,
      windowMs: WINDOW_MS,
      lockoutMs: LOCKOUT_MS,
    });
  }

  async function resetOnSuccess({
    subjects,
    snapshot,
    at = currentNow(),
  } = {}) {
    if (!Array.isArray(subjects) || subjects.length === 0) {
      throw new Error("Throttle subjects are required.");
    }
    return repository.resetOnSuccess({
      subjects: subjects.map(requireSubject),
      snapshot,
      at,
    });
  }

  return Object.freeze({
    subjectsForLogin,
    subjectsForTotp,
    getSnapshot,
    recordFailure,
    resetOnSuccess,
    async assertLoginAllowed({ email, ip, at = currentNow() }) {
      return getSnapshot({ subjects: subjectsForLogin({ email, ip }), at });
    },
    async recordLoginFailure({ email, ip, at = currentNow() }) {
      return recordFailure({ subjects: subjectsForLogin({ email, ip }), at });
    },
    async resetLoginOnSuccess({ email, ip, snapshot, at = currentNow() }) {
      return resetOnSuccess({
        subjects: subjectsForLogin({ email, ip }),
        snapshot,
        at,
      });
    },
    async assertTotpAllowed({ email, ip, challenge, at = currentNow() }) {
      return getSnapshot({
        subjects: subjectsForTotp({ email, ip, challenge }),
        at,
      });
    },
    async recordTotpFailure({ email, ip, challenge, at = currentNow() }) {
      return recordFailure({
        subjects: subjectsForTotp({ email, ip, challenge }),
        at,
      });
    },
    async resetTotpOnSuccess({
      email,
      ip,
      challenge,
      snapshot,
      at = currentNow(),
    }) {
      return resetOnSuccess({
        subjects: subjectsForTotp({ email, ip, challenge }),
        snapshot,
        at,
      });
    },
  });
}
