import assert from "node:assert/strict";
import express from "express";
import { describe, it } from "node:test";

import {
  buildCookieOptions,
  SESSION_COOKIE_NAME,
} from "../../src/config/session.js";
import { errorHandler } from "../../src/middleware/errors.js";
import {
  createCsrfProtection,
  CSRF_COOKIE_NAME,
  CSRF_HEADER_NAME,
} from "../../src/middleware/csrf.js";
import { createSessionMiddleware } from "../../src/middleware/session.js";
import {
  accountIdentifier,
  ipIdentifier,
} from "../../src/security/identifiers.js";
import { hashPassword, verifyPassword } from "../../src/security/password.js";
import { newOpaqueToken } from "../../src/security/tokens.js";
import {
  generateTotpCode,
  generateTotpSecret,
} from "../../src/security/totp.js";
import { encryptTotpSecret } from "../../src/security/totp-crypto.js";
import { signChallenge } from "../../src/security/challenges.js";
import {
  AuthError,
  createAuthService,
} from "../../src/services/auth-service.js";
import {
  createAuthThrottle,
  ThrottleError,
} from "../../src/services/auth-throttle.js";
import {
  createSessionService,
  SessionError,
} from "../../src/services/session-service.js";
import { createAuthController } from "../../src/controllers/auth.js";
import { createAuthRouter } from "../../src/routes/auth.js";

const challengeKey = Buffer.alloc(32, 3);
const totpEncryptionKey = Buffer.alloc(32, 4);
const throttleKey = Buffer.alloc(32, 5);
const security = {
  challengeKey,
  totpEncryptionKey,
  throttleKey,
  publicOrigin: "http://127.0.0.1:5173",
  trustProxy: false,
};
const email = "owner@example.test";
const ip = "192.0.2.25";
const password = "correct-horse-battery-staple-15";

function keyOf(subject) {
  return `${subject.subjectType}:${subject.subjectHash}`;
}

function parseTimestamp(value) {
  return value instanceof Date
    ? value
    : new Date(`${String(value).replace(" ", "T")}Z`);
}

/** In-memory mirror of G4 admin_sessions conditional guards. */
function createSessionRepository() {
  const rows = new Map();
  const activeAdmins = new Set([1]);
  let nextId = 1;
  const isActive = (row, nowAt, cutoff) =>
    Boolean(row) &&
    activeAdmins.has(row.adminId) &&
    row.revokedAt == null &&
    row.totpVerifiedAt != null &&
    parseTimestamp(row.expiresAt) > parseTimestamp(nowAt) &&
    parseTimestamp(row.lastActivityAt) >= parseTimestamp(cutoff);

  return {
    rows,
    activeAdmins,
    async createPending({ adminId, tokenHash, expiresAt, lastActivityAt }) {
      const id = nextId++;
      rows.set(tokenHash, {
        id,
        adminId,
        tokenHash,
        expiresAt,
        lastActivityAt,
        totpVerifiedAt: null,
        revokedAt: null,
      });
      return id;
    },
    async findByTokenHash(tokenHash) {
      const row = rows.get(tokenHash);
      return row ? { ...row } : null;
    },
    async findActiveSessionByHash({ tokenHash, nowAt, inactivityCutoff }) {
      const row = rows.get(tokenHash);
      return isActive(row, nowAt, inactivityCutoff) ? { ...row } : null;
    },
    async touchActivity({ id, tokenHash, at, nowAt, inactivityCutoff }) {
      const row = rows.get(tokenHash);
      if (!row || row.id !== id || !isActive(row, nowAt, inactivityCutoff)) {
        return false;
      }
      row.lastActivityAt = new Date(
        Math.max(parseTimestamp(row.lastActivityAt).getTime(), at.getTime()),
      );
      return true;
    },
    async consumeChallengeAndAuthenticate({
      challengeHash,
      sessionHash,
      adminId,
      totpVerifiedAt,
      lastActivityAt,
      expiresAt,
      nowAt,
    }) {
      const row = rows.get(challengeHash);
      if (
        !row ||
        !activeAdmins.has(row.adminId) ||
        row.adminId !== adminId ||
        row.totpVerifiedAt != null ||
        row.revokedAt != null ||
        parseTimestamp(row.expiresAt) <= parseTimestamp(nowAt)
      ) {
        return false;
      }
      rows.delete(challengeHash);
      row.tokenHash = sessionHash;
      row.totpVerifiedAt = totpVerifiedAt;
      row.lastActivityAt = lastActivityAt;
      row.expiresAt = expiresAt;
      rows.set(sessionHash, row);
      return true;
    },
    async rotate({ id, oldHash, newHash, at, nowAt }) {
      const row = rows.get(oldHash);
      const cutoff = new Date(parseTimestamp(nowAt).getTime() - 30 * 60 * 1000);
      if (!row || row.id !== id || !isActive(row, nowAt, cutoff)) {
        return false;
      }
      rows.delete(oldHash);
      row.tokenHash = newHash;
      row.lastActivityAt = at;
      rows.set(newHash, row);
      return true;
    },
    async revoke({ id, at }) {
      for (const row of rows.values()) {
        if (row.id === id && row.revokedAt == null) {
          row.revokedAt = at;
          return true;
        }
      }
      return false;
    },
    async revokeAllForAdmin({ adminId, at }) {
      let count = 0;
      for (const row of rows.values()) {
        if (row.adminId === adminId && row.revokedAt == null) {
          row.revokedAt = at;
          count += 1;
        }
      }
      return count;
    },
    async revokeInactiveByTokenHash({ tokenHash, at }) {
      const row = rows.get(tokenHash);
      if (
        !row ||
        activeAdmins.has(row.adminId) ||
        row.revokedAt != null ||
        row.totpVerifiedAt == null ||
        parseTimestamp(row.expiresAt) <= parseTimestamp(at)
      ) {
        return false;
      }
      row.revokedAt = at;
      return true;
    },
  };
}

/** Snapshot-guarded fake for G5-A auth_login_attempts. */
function createAttemptsRepository() {
  const rows = new Map();
  return {
    rows,
    async getSubjects({ subjects }) {
      return subjects
        .map((subject) => rows.get(keyOf(subject)))
        .filter(Boolean)
        .map((row) => ({ ...row }));
    },
    async recordFailures({ subjects, at, maxFailures, windowMs, lockoutMs }) {
      const windowStart = new Date(at.getTime() - windowMs);
      const results = subjects.map((subject) => {
        const key = keyOf(subject);
        const row = rows.get(key);
        const expired =
          !row ||
          (row.lockedUntil !== null && row.lockedUntil <= at) ||
          row.windowStartedAt <= windowStart;
        const failedCount = expired ? 1 : row.failedCount + 1;
        const windowStartedAt = expired ? at : row.windowStartedAt;
        let lockedUntil = null;
        if (!expired && row.lockedUntil !== null && row.lockedUntil > at) {
          lockedUntil = row.lockedUntil;
        } else if (failedCount >= maxFailures) {
          lockedUntil = new Date(at.getTime() + lockoutMs);
        }
        const next = {
          ...subject,
          failedCount,
          windowStartedAt,
          lockedUntil,
        };
        rows.set(key, next);
        return { ...next, locked: lockedUntil !== null && lockedUntil > at };
      });
      const retryAfterSeconds = results.reduce(
        (maximum, entry) =>
          entry.locked
            ? Math.max(
                maximum,
                Math.ceil((entry.lockedUntil.getTime() - at.getTime()) / 1000),
              )
            : maximum,
        0,
      );
      return {
        subjects: results,
        locked: retryAfterSeconds > 0,
        retryAfterSeconds,
      };
    },
    async resetOnSuccess({ subjects, snapshot, at }) {
      const expected = new Map(snapshot.map((row) => [keyOf(row), row]));
      let count = 0;
      for (const subject of subjects) {
        const row = rows.get(keyOf(subject));
        const previous = expected.get(keyOf(subject));
        if (
          row &&
          previous &&
          row.failedCount === previous.failedCount &&
          row.windowStartedAt.getTime() ===
            previous.windowStartedAt.getTime() &&
          (row.lockedUntil === null || row.lockedUntil <= at)
        ) {
          rows.set(keyOf(subject), {
            ...subject,
            failedCount: 0,
            windowStartedAt: at,
            lockedUntil: null,
          });
          count += 1;
        }
      }
      return count;
    },
  };
}

function createAdminsRepository(rows) {
  return {
    async findActiveByEmail(value) {
      const row = rows.find(
        (item) =>
          item.email === value &&
          (item.is_active === 1 || item.is_active === true),
      );
      return row ? { ...row } : null;
    },
    async findActiveById(id) {
      const row = rows.find(
        (item) =>
          item.id === id && (item.is_active === 1 || item.is_active === true),
      );
      return row ? { ...row } : null;
    },
  };
}

async function createFixture({
  hooks = {},
  inactive = false,
  overrides = {},
} = {}) {
  const sequence = [];
  const totpSecret = generateTotpSecret();
  const totpSecretBlob = encryptTotpSecret(
    Buffer.from(totpSecret),
    totpEncryptionKey,
  );
  const passwordHash = await hashPassword(password);
  const adminRow = {
    id: 1,
    email,
    display_name: "Owner",
    password_hash: passwordHash,
    totp_secret_encrypted: totpSecretBlob,
    totp_enrolled_at: new Date(),
    is_active: inactive ? 0 : 1,
  };
  const adminsRepository = createAdminsRepository([adminRow]);
  const attemptsRepository = createAttemptsRepository();
  const baseThrottle = createAuthThrottle({
    repository: attemptsRepository,
    security,
  });
  let loginChecks = 0;
  let totpChecks = 0;
  const throttle = Object.freeze({
    ...baseThrottle,
    async assertLoginAllowed(args) {
      loginChecks += 1;
      sequence.push(`assertLoginAllowed:${loginChecks}`);
      if (hooks.onLoginCheck) {
        hooks.onLoginCheck(loginChecks);
      }
      return baseThrottle.assertLoginAllowed(args);
    },
    async assertTotpAllowed(args) {
      totpChecks += 1;
      sequence.push(`assertTotpAllowed:${totpChecks}`);
      if (hooks.onTotpCheck) {
        hooks.onTotpCheck(totpChecks);
      }
      return baseThrottle.assertTotpAllowed(args);
    },
    async recordLoginFailure(args) {
      sequence.push("recordLoginFailure");
      return baseThrottle.recordLoginFailure(args);
    },
    async recordTotpFailure(args) {
      sequence.push("recordTotpFailure");
      return baseThrottle.recordTotpFailure(args);
    },
    async resetLoginOnSuccess(args) {
      sequence.push("resetLoginOnSuccess");
      return baseThrottle.resetLoginOnSuccess(args);
    },
    async resetTotpOnSuccess(args) {
      sequence.push("resetTotpOnSuccess");
      return baseThrottle.resetTotpOnSuccess(args);
    },
  });

  const sessionRepository = createSessionRepository();
  const rawSessionService = createSessionService({
    repository: sessionRepository,
    security,
  });
  const sessionService = Object.freeze({
    ...rawSessionService,
    async issuePendingChallenge(args) {
      sequence.push("issuePendingChallenge");
      return rawSessionService.issuePendingChallenge(args);
    },
    async completeTotp(args) {
      sequence.push("completeTotp");
      return rawSessionService.completeTotp(args);
    },
    async resolve(token) {
      return rawSessionService.resolve(token);
    },
    async revokeSession(args) {
      sequence.push("revokeSession");
      return rawSessionService.revokeSession(args);
    },
  });

  let dummyVerifications = 0;
  const authService = createAuthService({
    adminsRepository,
    throttle,
    sessionService,
    security,
    primitives: {
      async verifyPassword(storedHash, candidate) {
        if (storedHash !== passwordHash) {
          dummyVerifications += 1;
        }
        return verifyPassword(storedHash, candidate);
      },
      ...overrides,
    },
  });

  return Object.freeze({
    security,
    sequence,
    adminsRepository,
    attemptsRepository,
    throttle,
    sessionRepository,
    sessionService,
    authService,
    adminRow,
    totpSecret,
    totpSecretBlob,
    getDummyVerifications: () => dummyVerifications,
  });
}

function loginSubjects() {
  return [
    {
      subjectType: "account",
      subjectHash: accountIdentifier(email, throttleKey),
    },
    { subjectType: "ip", subjectHash: ipIdentifier(ip, throttleKey) },
  ];
}

async function issuedChallenge(fixture) {
  const attempt = await fixture.authService.login({ email, password, ip });
  return attempt.challenge;
}

async function withAuthApp(fixture, run) {
  const csrf = createCsrfProtection({ security: fixture.security });
  const controller = createAuthController({
    csrf,
    authService: fixture.authService,
    security: fixture.security,
  });
  const app = express();
  app.disable("x-powered-by");
  app.use(
    createSessionMiddleware({
      service: fixture.sessionService,
      security: fixture.security,
      cookieOptions: buildCookieOptions(fixture.security),
    }),
  );
  app.use(csrf.middleware);
  app.use(express.json({ limit: "100kb" }));
  app.use("/api/v1/auth", createAuthRouter({ controller }));
  app.use(errorHandler);

  const server = await new Promise((resolve, reject) => {
    const instance = app.listen(0, "127.0.0.1", () => resolve(instance));
    instance.once("error", reject);
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  try {
    await run({ baseUrl, csrf });
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
}

function csrfFrom(response) {
  const entry = response.headers
    .getSetCookie()
    .find((value) => value.startsWith(`${CSRF_COOKIE_NAME}=`));
  return entry
    ? {
        header: entry,
        token: entry.split(";")[0].slice(`${CSRF_COOKIE_NAME}=`.length),
      }
    : null;
}

async function callAuth(
  baseUrl,
  {
    method = "GET",
    path = "/session",
    body,
    cookie,
    token,
    origin = security.publicOrigin,
    secFetchSite = "same-origin",
    contentType = "application/json",
  } = {},
) {
  const headers = {};
  if (origin !== null) {
    headers.origin = origin;
  }
  if (secFetchSite !== null) {
    headers["sec-fetch-site"] = secFetchSite;
  }
  if (method === "POST" && contentType !== null) {
    headers["content-type"] = contentType;
  }
  if (token) {
    headers[CSRF_HEADER_NAME] = token;
  }
  if (cookie) {
    headers.cookie = cookie;
  }
  const response = await fetch(`${baseUrl}/api/v1/auth${path}`, {
    method,
    headers,
    body: method === "POST" ? JSON.stringify(body ?? {}) : undefined,
  });
  return {
    response,
    body: await response.json(),
    cookies: response.headers.getSetCookie(),
    csrf: csrfFrom(response),
  };
}

describe("auth service", () => {
  it("issues a pending challenge without creating an authenticated session", async () => {
    const fixture = await createFixture();
    const result = await fixture.authService.login({ email, password, ip });

    assert.equal(typeof result.challenge, "string");
    assert.ok(result.expiresAt instanceof Date);
    assert.deepEqual(fixture.sequence, [
      "assertLoginAllowed:1",
      "assertLoginAllowed:2",
      "resetLoginOnSuccess",
      "issuePendingChallenge",
    ]);
    assert.equal(fixture.sequence.includes("completeTotp"), false);
    assert.equal(
      [...fixture.sessionRepository.rows.values()][0].totpVerifiedAt,
      null,
    );
    assert.equal(fixture.getDummyVerifications(), 0);
  });

  it("uses dummy Argon2id verification for unknown and inactive accounts", async () => {
    const unknown = await createFixture();
    await assert.rejects(
      () =>
        unknown.authService.login({
          email: "nobody@example.test",
          password,
          ip,
        }),
      (error) =>
        error instanceof AuthError &&
        error.code === "INVALID_CREDENTIALS" &&
        error.status === 401,
    );
    assert.equal(unknown.getDummyVerifications(), 1);
    assert.equal(unknown.sessionRepository.rows.size, 0);
    assert.equal(unknown.attemptsRepository.rows.size, 2);

    const inactive = await createFixture({ inactive: true });
    await assert.rejects(
      () => inactive.authService.login({ email, password, ip }),
      (error) => error.code === "INVALID_CREDENTIALS",
    );
    assert.equal(inactive.getDummyVerifications(), 1);
    assert.equal(inactive.sessionRepository.rows.size, 0);
  });

  it("locks out account and IP after five password failures with separate TOTP namespaces", async () => {
    const fixture = await createFixture();
    for (let attempt = 0; attempt < 5; attempt += 1) {
      await assert.rejects(
        () =>
          fixture.authService.login({
            email,
            password: "wrong-password-15",
            ip,
          }),
        (error) => error.code === "INVALID_CREDENTIALS",
      );
    }
    const subjects = loginSubjects();
    const stored = fixture.attemptsRepository.rows;
    assert.equal(stored.get(keyOf(subjects[0])).failedCount, 5);
    assert.equal(stored.get(keyOf(subjects[1])).failedCount, 5);
    assert.equal(stored.get(keyOf(subjects[0])).lockedUntil !== null, true);

    await assert.rejects(
      () => fixture.authService.login({ email, password, ip }),
      (error) =>
        error instanceof ThrottleError &&
        error.code === "RATE_LIMITED" &&
        error.retryAfterSeconds > 0 &&
        error.retryAfterSeconds <= 900,
    );

    const totpFixture = await createFixture();
    const challenge = await issuedChallenge(totpFixture);
    for (let attempt = 0; attempt < 3; attempt += 1) {
      await assert.rejects(
        () =>
          totpFixture.authService.verifyTotp({
            challenge,
            code: "000000",
            ip,
          }),
        (error) =>
          error.code === "CHALLENGE_INVALID" || error.code === "TOTP_INVALID",
      );
    }
    const totpSuccess = await totpFixture.authService.verifyTotp({
      challenge,
      code: await generateTotpCode(totpFixture.totpSecret),
      ip,
    });
    assert.equal(totpSuccess.session.totpVerifiedAt != null, true);
  });

  it("performs the F-R3 post-verification throttle re-check before issuing a challenge", async () => {
    const fixture = await createFixture({
      hooks: {
        onLoginCheck(count) {
          if (count === 2) {
            throw new ThrottleError(
              "RATE_LIMITED",
              "Too many failed attempts.",
              900,
            );
          }
        },
      },
    });
    await assert.rejects(
      () => fixture.authService.login({ email, password, ip }),
      (error) => error.code === "RATE_LIMITED",
    );
    assert.equal(fixture.sequence.includes("issuePendingChallenge"), false);
    assert.equal(fixture.sessionRepository.rows.size, 0);
  });

  it("preserves newer concurrent failures through snapshot-guarded resets", async () => {
    let concurrentRecorded = false;
    const fixture = await createFixture();
    const originalReset = fixture.throttle.resetLoginOnSuccess;
    const wrapped = Object.freeze({
      ...fixture.throttle,
      async resetLoginOnSuccess(args) {
        if (!concurrentRecorded) {
          concurrentRecorded = true;
          await fixture.throttle.recordLoginFailure({ email, ip });
        }
        return originalReset(args);
      },
    });
    const service = createAuthService({
      adminsRepository: fixture.adminsRepository,
      throttle: wrapped,
      sessionService: fixture.sessionService,
      security,
      primitives: { verifyPassword },
    });

    await service.login({ email, password, ip });
    const [account] = loginSubjects();
    assert.equal(
      fixture.attemptsRepository.rows.get(keyOf(account)).failedCount,
      1,
    );
  });

  it("rejects expired, wrong-purpose and foreign-admin challenges without TOTP work", async () => {
    const fixture = await createFixture();
    const nowSeconds = Math.floor(Date.now() / 1000);
    const wrongPurpose = signChallenge(
      {
        p: "initial_enrollment",
        a: 1,
        j: newOpaqueToken(16),
        iat: nowSeconds,
        exp: nowSeconds + 60,
      },
      challengeKey,
    );
    const foreignAdmin = signChallenge(
      {
        p: "login_verify",
        a: 2,
        j: newOpaqueToken(16),
        iat: nowSeconds,
        exp: nowSeconds + 60,
      },
      challengeKey,
    );

    const validCode = await generateTotpCode(fixture.totpSecret);
    for (const challenge of [wrongPurpose, foreignAdmin]) {
      await assert.rejects(
        () =>
          fixture.authService.verifyTotp({
            challenge,
            code: validCode,
            ip,
          }),
        (error) => error.code === "CHALLENGE_INVALID",
      );
    }
    assert.equal(fixture.sequence.includes("completeTotp"), false);
    assert.equal(fixture.attemptsRepository.rows.size, 0);

    const expiredFixture = await createFixture({
      overrides: {
        verifyChallenge() {
          throw new Error("Challenge has expired.");
        },
      },
    });
    await assert.rejects(
      () =>
        expiredFixture.authService.verifyTotp({
          challenge: signChallenge(
            {
              p: "login_verify",
              a: 1,
              j: newOpaqueToken(16),
              iat: nowSeconds,
              exp: nowSeconds + 60,
            },
            challengeKey,
          ),
          code: "123456",
          ip,
        }),
      (error) => error.code === "CHALLENGE_EXPIRED",
    );
  });

  it("executes the critical TOTP sequence before creating a session and prevents replay", async () => {
    const fixture = await createFixture();
    const challenge = await issuedChallenge(fixture);
    const code = await generateTotpCode(fixture.totpSecret);
    fixture.sequence.length = 0;

    const result = await fixture.authService.verifyTotp({
      challenge,
      code,
      ip,
    });
    assert.deepEqual(fixture.sequence, [
      "assertTotpAllowed:1",
      "assertTotpAllowed:2",
      "completeTotp",
      "resetTotpOnSuccess",
    ]);
    assert.equal(result.session.totpVerifiedAt != null, true);
    assert.deepEqual(Object.keys(result.session).sort(), [
      "adminId",
      "expiresAt",
      "id",
      "lastActivityAt",
      "totpVerifiedAt",
    ]);
    assert.equal([...fixture.sessionRepository.rows.values()].length, 1);
    assert.equal(
      [...fixture.sessionRepository.rows.values()][0].totpVerifiedAt != null,
      true,
    );
    const serialized = JSON.stringify(result.session);
    assert.equal(serialized.includes(fixture.adminRow.password_hash), false);
    assert.equal(
      serialized.includes(
        fixture.adminRow.totp_secret_encrypted.toString("hex"),
      ),
      false,
    );
    assert.equal(serialized.includes(result.token), false);
    assert.notEqual(result.token, challenge);

    await assert.rejects(
      () => fixture.authService.verifyTotp({ challenge, code, ip }),
      (error) =>
        error instanceof SessionError && error.code === "CHALLENGE_CONSUMED",
    );
  });

  it("records TOTP failures in a separate namespace and does not call completeTotp", async () => {
    const fixture = await createFixture();
    const challenge = await issuedChallenge(fixture);
    fixture.sequence.length = 0;

    await assert.rejects(
      () => fixture.authService.verifyTotp({ challenge, code: "000000", ip }),
      (error) =>
        error instanceof AuthError &&
        error.code === "TOTP_INVALID" &&
        error.status === 401,
    );
    assert.deepEqual(fixture.sequence, [
      "assertTotpAllowed:1",
      "recordTotpFailure",
    ]);
    assert.equal(fixture.sequence.includes("completeTotp"), false);

    const [account, address] = loginSubjects();
    assert.equal(fixture.attemptsRepository.rows.has(keyOf(account)), false);
    assert.equal(fixture.attemptsRepository.rows.has(keyOf(address)), false);
  });

  it("blocks session creation when the F-R3 second TOTP check locks out", async () => {
    const fixture = await createFixture({
      hooks: {
        onTotpCheck(count) {
          if (count === 2) {
            throw new ThrottleError(
              "RATE_LIMITED",
              "Too many failed attempts.",
              900,
            );
          }
        },
      },
    });
    const challenge = await issuedChallenge(fixture);
    fixture.sequence.length = 0;

    const validCode = await generateTotpCode(fixture.totpSecret);
    await assert.rejects(
      () =>
        fixture.authService.verifyTotp({
          challenge,
          code: validCode,
          ip,
        }),
      (error) => error.code === "RATE_LIMITED",
    );
    assert.equal(fixture.sequence.includes("completeTotp"), false);
    assert.equal(
      [...fixture.sessionRepository.rows.values()][0].totpVerifiedAt,
      null,
    );
  });

  it("revokes sessions on logout", async () => {
    const fixture = await createFixture();
    const challenge = await issuedChallenge(fixture);
    const { token } = await fixture.authService.verifyTotp({
      challenge,
      code: await generateTotpCode(fixture.totpSecret),
      ip,
    });
    assert.equal(await fixture.authService.logout({ token }), true);
    assert.equal(await fixture.sessionService.resolve(token), null);
    assert.equal(await fixture.authService.logout({ token: "" }), false);
  });

  it("denies and lazily revokes an existing session when the administrator is deactivated", async () => {
    const fixture = await createFixture();
    const challenge = await issuedChallenge(fixture);
    const { token } = await fixture.authService.verifyTotp({
      challenge,
      code: await generateTotpCode(fixture.totpSecret),
      ip,
    });

    fixture.sessionRepository.activeAdmins.delete(1);
    fixture.adminRow.is_active = 0;
    fixture.adminRow.deactivated_at = new Date();

    assert.equal(await fixture.sessionService.resolve(token), null);
    const rows = [...fixture.sessionRepository.rows.values()];
    assert.equal(rows.length, 1);
    assert.equal(rows[0].revokedAt instanceof Date, true);

    fixture.sessionRepository.activeAdmins.add(1);
    assert.equal(await fixture.sessionService.resolve(token), null);
    await assert.rejects(
      () => fixture.authService.login({ email, password, ip }),
      (error) => error.code === "INVALID_CREDENTIALS",
    );
  });
});

describe("auth HTTP endpoints", () => {
  it("completes the full login, TOTP, session and logout flow with safe cookies", async () => {
    const fixture = await createFixture();
    await withAuthApp(fixture, async ({ baseUrl }) => {
      const initial = await callAuth(baseUrl);
      assert.equal(initial.response.status, 200);
      assert.equal(initial.response.headers.get("cache-control"), "no-store");
      assert.equal(initial.body.authenticated, false);
      assert.equal(initial.body.session, null);
      assert.equal(initial.csrf.header.includes("HttpOnly"), false);
      const anonCookie = `${CSRF_COOKIE_NAME}=${initial.csrf.token}`;

      const login = await callAuth(baseUrl, {
        method: "POST",
        path: "/login",
        body: { email, password },
        cookie: anonCookie,
        token: initial.csrf.token,
      });
      assert.equal(login.response.status, 200);
      assert.equal(login.body.expiresAt !== undefined, true);
      assert.equal(
        login.cookies.some((value) =>
          new RegExp(`^${SESSION_COOKIE_NAME}=[A-Za-z0-9]`).test(value),
        ),
        false,
      );
      assert.notEqual(login.csrf.token, initial.csrf.token);
      const loginCsrfCookie = `${CSRF_COOKIE_NAME}=${login.csrf.token}`;

      const badTotp = await callAuth(baseUrl, {
        method: "POST",
        path: "/totp-verify",
        body: { challenge: login.body.challenge, code: "000000" },
        cookie: loginCsrfCookie,
        token: login.csrf.token,
      });
      assert.equal(badTotp.response.status, 401);
      assert.equal(badTotp.body.error.code, "TOTP_INVALID");
      assert.notEqual(badTotp.csrf.token, login.csrf.token);
      assert.equal(
        badTotp.cookies.some((value) =>
          new RegExp(`^${SESSION_COOKIE_NAME}=[A-Za-z0-9]`).test(value),
        ),
        false,
      );
      const retryCsrfCookie = `${CSRF_COOKIE_NAME}=${badTotp.csrf.token}`;

      const verified = await callAuth(baseUrl, {
        method: "POST",
        path: "/totp-verify",
        body: {
          challenge: login.body.challenge,
          code: await generateTotpCode(fixture.totpSecret),
        },
        cookie: retryCsrfCookie,
        token: badTotp.csrf.token,
      });
      assert.equal(verified.response.status, 200);
      assert.equal(verified.response.headers.get("cache-control"), "no-store");
      assert.equal(verified.body.authenticated, true);
      assert.deepEqual(Object.keys(verified.body.session).sort(), [
        "adminId",
        "expiresAt",
        "id",
        "lastActivityAt",
        "totpVerifiedAt",
      ]);
      // G4 clears the absent session cookie first; the fresh cookie is appended after it.
      const sessionHeaders = verified.cookies.filter((value) =>
        value.startsWith(`${SESSION_COOKIE_NAME}=`),
      );
      assert.equal(sessionHeaders.length, 2);
      assert.equal(sessionHeaders[0].includes("Max-Age=0"), true);
      const sessionCookieHeader = sessionHeaders[1];
      assert.equal(sessionCookieHeader.includes("HttpOnly"), true);
      assert.equal(sessionCookieHeader.includes("SameSite=Lax"), true);
      assert.match(sessionCookieHeader, /^visco_session=[A-Za-z0-9]/);
      assert.equal(verified.cookies[2].includes("HttpOnly"), false);
      const sessionCookie = sessionCookieHeader.split(";")[0];
      const authedCsrfCookie = `${CSRF_COOKIE_NAME}=${verified.csrf.token}`;
      const authedCookie = `${sessionCookie}; ${authedCsrfCookie}`;

      const session = await callAuth(baseUrl, { cookie: authedCookie });
      assert.equal(session.response.status, 200);
      assert.equal(session.body.authenticated, true);
      assert.equal(session.body.session.totpVerifiedAt != null, true);
      assert.notEqual(session.csrf.token, verified.csrf.token);
      const currentCsrf = `${CSRF_COOKIE_NAME}=${session.csrf.token}`;

      const logout = await callAuth(baseUrl, {
        method: "POST",
        path: "/logout",
        body: {},
        cookie: `${sessionCookie}; ${currentCsrf}`,
        token: session.csrf.token,
      });
      assert.equal(logout.response.status, 200);
      assert.deepEqual(logout.body, {
        authenticated: false,
        session: null,
        csrfToken: logout.csrf.token,
      });
      assert.equal(
        logout.cookies.some(
          (value) =>
            value.includes(`${SESSION_COOKIE_NAME}=;`) &&
            value.includes("Max-Age=0"),
        ),
        true,
      );
      assert.equal(
        logout.cookies.some((value) =>
          value.startsWith(`${CSRF_COOKIE_NAME}=`),
        ),
        true,
      );

      const idempotent = await callAuth(baseUrl, {
        method: "POST",
        path: "/logout",
        body: {},
        cookie: `${CSRF_COOKIE_NAME}=${logout.csrf.token}`,
        token: logout.csrf.token,
      });
      assert.equal(idempotent.response.status, 200);
      assert.equal(idempotent.body.authenticated, false);
      assert.equal(
        idempotent.cookies.some(
          (value) =>
            value.includes(`${SESSION_COOKIE_NAME}=;`) &&
            value.includes("Max-Age=0"),
        ),
        true,
      );
      assert.equal(
        idempotent.cookies.some((value) =>
          value.startsWith(`${CSRF_COOKIE_NAME}=`),
        ),
        true,
      );

      assert.equal(
        await fixture.sessionService.resolve(sessionCookie.split("=")[1]),
        null,
      );
    });
  });

  it("enforces request security headers without mutating cookies or throttling", async () => {
    const fixture = await createFixture();
    await withAuthApp(fixture, async ({ baseUrl }) => {
      const initial = await callAuth(baseUrl);
      const cookie = `${CSRF_COOKIE_NAME}=${initial.csrf.token}`;
      const cases = [
        { path: "/login", origin: null, expected: "ORIGIN_INVALID" },
        {
          path: "/login",
          secFetchSite: "cross-site",
          expected: "FETCH_SITE_INVALID",
        },
        {
          path: "/login",
          contentType: "text/plain",
          expected: "CONTENT_TYPE_INVALID",
        },
        { path: "/login", token: null, expected: "CSRF_INVALID" },
        {
          path: "/totp-verify",
          origin: "https://evil.test",
          expected: "ORIGIN_INVALID",
        },
        { path: "/logout", secFetchSite: null, expected: "FETCH_SITE_INVALID" },
      ];
      for (const entry of cases) {
        const response = await callAuth(baseUrl, {
          method: "POST",
          path: entry.path,
          body: { email, password },
          cookie,
          token: initial.csrf.token,
          ...entry,
        });
        assert.equal(response.response.status, 403, entry.expected);
        assert.equal(response.body.error.code, entry.expected);
        assert.equal(
          response.cookies.some((value) =>
            value.startsWith(`${CSRF_COOKIE_NAME}=`),
          ),
          false,
        );
        assert.equal(
          response.response.headers.get("cache-control"),
          "no-store",
        );
      }
      assert.equal(fixture.attemptsRepository.rows.size, 0);
      assert.equal(fixture.sessionRepository.rows.size, 0);
    });
  });

  it("returns 429 with Retry-After and rotates CSRF on failed POST responses", async () => {
    const fixture = await createFixture();
    await withAuthApp(fixture, async ({ baseUrl }) => {
      let token = (await callAuth(baseUrl)).csrf;
      let cookie = `${CSRF_COOKIE_NAME}=${token.token}`;
      for (let attempt = 0; attempt < 5; attempt += 1) {
        const response = await callAuth(baseUrl, {
          method: "POST",
          path: "/login",
          body: { email, password: "wrong-password-15" },
          cookie,
          token: token.token,
        });
        assert.equal(response.response.status, 401);
        assert.equal(response.body.error.code, "INVALID_CREDENTIALS");
        assert.notEqual(response.csrf.token, token.token);
        token = response.csrf;
        cookie = `${CSRF_COOKIE_NAME}=${token.token}`;
      }
      const locked = await callAuth(baseUrl, {
        method: "POST",
        path: "/login",
        body: { email, password },
        cookie,
        token: token.token,
      });
      assert.equal(locked.response.status, 429);
      assert.equal(locked.body.error.code, "RATE_LIMITED");
      assert.ok(Number(locked.response.headers.get("retry-after")) > 0);
      assert.notEqual(locked.csrf.token, token.token);
      assert.equal(locked.response.headers.get("cache-control"), "no-store");
    });
  });
});
