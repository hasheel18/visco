import assert from "node:assert/strict";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";

import { createApp } from "../../src/app.js";
import { startServer } from "../../src/server.js";
import { createAuthStack, loadAuthEnabled } from "../../src/config/auth.js";
import { loadConfig } from "../../src/config/index.js";
import { dbPool } from "../../src/db/pool.js";
import { createCsrfProtection } from "../../src/middleware/csrf.js";
import { hashPassword } from "../../src/security/password.js";
import {
  generateTotpCode,
  generateTotpSecret,
} from "../../src/security/totp.js";
import { encryptTotpSecret } from "../../src/security/totp-crypto.js";

const key = (byte) => Buffer.alloc(32, byte).toString("base64");
const email = "owner@example.test";
const password = "correct-horse-battery-staple-15";
const origin = "http://127.0.0.1:5173";
const sessionCookieName = "visco_session";
const csrfCookieName = "visco_csrf";

function syntheticEnv(overrides = {}) {
  return {
    NODE_ENV: "test",
    AUTH_ENABLED: "true",
    DB_HOST: "192.0.2.1",
    DB_PORT: "1",
    DB_NAME: "visco_test",
    DB_USER: "synthetic_app_user",
    DB_PASSWORD: "synthetic-local-password",
    DB_CONNECT_TIMEOUT: "1",
    TOTP_ENCRYPTION_KEY: key(4),
    CHALLENGE_KEY: key(3),
    THROTTLE_KEY: key(5),
    PUBLIC_ORIGIN: origin,
    TRUST_PROXY: "false",
    ...overrides,
  };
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
  const keyOf = (subject) => `${subject.subjectType}:${subject.subjectHash}`;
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
        const keyOfSubject = keyOf(subject);
        const row = rows.get(keyOfSubject);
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
        rows.set(keyOfSubject, next);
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

async function createFixture(envOverrides = {}) {
  const env = syntheticEnv(envOverrides);
  const totpSecret = generateTotpSecret();
  const totpSecretBlob = encryptTotpSecret(
    Buffer.from(totpSecret),
    Buffer.from(env.TOTP_ENCRYPTION_KEY, "base64"),
  );
  const adminRow = {
    id: 1,
    email,
    display_name: "Owner",
    password_hash: await hashPassword(password),
    totp_secret_encrypted: totpSecretBlob,
    totp_enrolled_at: new Date(),
    is_active: 1,
  };
  const repositories = {
    adminsRepository: createAdminsRepository([adminRow]),
    attemptsRepository: createAttemptsRepository(),
    sessionRepository: createSessionRepository(),
  };
  const stack = createAuthStack({ env, repositories });
  return { env, stack, repositories, adminRow, totpSecret, totpSecretBlob };
}

function csrfFrom(response) {
  const entry = response.headers
    .getSetCookie()
    .find((value) => value.startsWith(`${csrfCookieName}=`));
  return entry
    ? {
        header: entry,
        token: entry.split(";")[0].slice(`${csrfCookieName}=`.length),
      }
    : null;
}

async function withApp(fixture, run) {
  const config = loadConfig({
    NODE_ENV: "test",
    HOST: "127.0.0.1",
    PORT: "3001",
    JSON_BODY_LIMIT: "100kb",
  });
  const app = createApp({
    config,
    security: fixture?.stack.security,
    session: fixture?.stack.sessionMiddleware,
    csrf: fixture?.stack.csrfMiddleware,
    authRouter: fixture?.stack.authRouter,
  });
  const server = await new Promise((resolve, reject) => {
    const instance = app.listen(0, "127.0.0.1", () => resolve(instance));
    instance.once("error", reject);
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  try {
    await run({ baseUrl, app });
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
}

async function request(
  baseUrl,
  {
    method = "GET",
    path = "/api/v1/auth/session",
    body,
    cookie,
    token,
    originHeader = null,
    secFetchSite = "same-origin",
    contentType = "application/json",
  } = {},
) {
  const headers = {};
  if (originHeader !== null) {
    headers.origin = originHeader;
  }
  if (secFetchSite !== null) {
    headers["sec-fetch-site"] = secFetchSite;
  }
  if (method === "POST" && contentType !== null) {
    headers["content-type"] = contentType;
  }
  if (token) {
    headers["x-csrf-token"] = token;
  }
  if (cookie) {
    headers.cookie = cookie;
  }
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body:
      method === "POST"
        ? body === undefined
          ? "{}"
          : JSON.stringify(body)
        : undefined,
  });
  return {
    response,
    body: await response.json(),
    cookies: response.headers.getSetCookie(),
    csrf: csrfFrom(response),
  };
}

async function withEnv(overrides, run) {
  const names = Object.keys(overrides);
  const original = new Map(names.map((name) => [name, process.env[name]]));
  try {
    for (const [name, value] of Object.entries(overrides)) {
      if (value === undefined) {
        delete process.env[name];
      } else {
        process.env[name] = value;
      }
    }
    return await run();
  } finally {
    for (const [name, value] of original) {
      if (value === undefined) {
        delete process.env[name];
      } else {
        process.env[name] = value;
      }
    }
  }
}

describe("AUTH_ENABLED policy", () => {
  it("defaults to false in development and test", () => {
    assert.equal(loadAuthEnabled({ NODE_ENV: "development" }), false);
    assert.equal(loadAuthEnabled({ NODE_ENV: "test" }), false);
    assert.equal(
      loadAuthEnabled({ NODE_ENV: "development", AUTH_ENABLED: "" }),
      false,
    );
  });

  it("accepts explicit case-insensitive true/false with whitespace", () => {
    assert.equal(
      loadAuthEnabled({ NODE_ENV: "test", AUTH_ENABLED: " true " }),
      true,
    );
    assert.equal(
      loadAuthEnabled({ NODE_ENV: "development", AUTH_ENABLED: "TRUE" }),
      true,
    );
    assert.equal(
      loadAuthEnabled({ NODE_ENV: "test", AUTH_ENABLED: " False " }),
      false,
    );
    assert.equal(
      loadAuthEnabled({ NODE_ENV: "development", AUTH_ENABLED: "FALSE" }),
      false,
    );
  });

  it("rejects malformed values in development/test", () => {
    for (const value of ["yes", "1", "0", "true false", "enabled"]) {
      assert.throws(
        () => loadAuthEnabled({ NODE_ENV: "test", AUTH_ENABLED: value }),
        /AUTH_ENABLED must be true or false/,
      );
    }
  });

  it("fails closed in production unless AUTH_ENABLED=true", () => {
    for (const value of [undefined, "", "false", "FALSE", "yes"]) {
      const env = { NODE_ENV: "production" };
      if (value !== undefined) {
        env.AUTH_ENABLED = value;
      }
      assert.throws(
        () => loadAuthEnabled(env),
        /AUTH_ENABLED=true is required in production/,
      );
    }
    assert.equal(
      loadAuthEnabled({ NODE_ENV: "production", AUTH_ENABLED: " TRUE " }),
      true,
    );
  });

  it("fails closed before build loading or listen when production AUTH_ENABLED is missing or false", async () => {
    const before = { ...process.env };
    const productionConfig = Object.freeze({
      ...loadConfig({
        NODE_ENV: "production",
        HOST: "127.0.0.1",
        PORT: "1",
        JSON_BODY_LIMIT: "100kb",
      }),
      // If loadServerBuild were reached, it would throw a different error.
      serverBuildPath: path.join(tmpdir(), "visco-no-build", "index.js"),
    });

    try {
      for (const authEnabled of [undefined, "false"]) {
        await withEnv(
          { NODE_ENV: "production", AUTH_ENABLED: authEnabled },
          async () => {
            await assert.rejects(
              () => startServer(productionConfig),
              /AUTH_ENABLED=true is required in production/,
            );
          },
        );
      }
    } finally {
      assert.deepEqual({ ...process.env }, before);
    }
  });
});

describe("authentication composition", () => {
  it("requires all three security keys when authentication is enabled", () => {
    for (const name of [
      "CHALLENGE_KEY",
      "TOTP_ENCRYPTION_KEY",
      "THROTTLE_KEY",
    ]) {
      const env = syntheticEnv();
      delete env[name];
      const repositories = {
        adminsRepository: createAdminsRepository([]),
        attemptsRepository: createAttemptsRepository(),
        sessionRepository: createSessionRepository(),
      };
      assert.throws(
        () => createAuthStack({ env, repositories }),
        new RegExp(`${name} is required`),
      );
    }
  });

  it("validates required synthetic DB configuration even with injected repositories", () => {
    const env = syntheticEnv();
    delete env.DB_USER;
    assert.throws(
      () =>
        createAuthStack({
          env,
          repositories: {
            adminsRepository: createAdminsRepository([]),
            attemptsRepository: createAttemptsRepository(),
            sessionRepository: createSessionRepository(),
          },
        }),
      /DB_USER is required/,
    );
  });

  it("composes with injected repositories without establishing a database connection", async () => {
    // DB_HOST/DB_PORT point to an unreachable TEST-NET-1 endpoint; any real
    // connection attempt would fail. Injected repositories bypass dbPool entirely.
    // dbPool.getPool()/ping() invocation is intentionally not instrumented.
    const fixture = await createFixture();
    assert.equal(Object.isFrozen(fixture.stack), true);
    assert.equal(Object.isFrozen(fixture.stack.security), true);
    assert.equal(fixture.stack.security.publicOrigin, origin);
    assert.equal(typeof fixture.stack.sessionMiddleware, "function");
    assert.equal(typeof fixture.stack.csrfMiddleware, "function");
    assert.equal(typeof fixture.stack.authRouter, "function");

    await withApp(fixture, async ({ app }) => {
      const expected = loadConfig({
        NODE_ENV: "test",
        HOST: "127.0.0.1",
        PORT: "3001",
        JSON_BODY_LIMIT: "100kb",
      });
      assert.deepEqual(
        Object.keys(app.locals.config).sort(),
        Object.keys(expected).sort(),
      );
      assert.equal(app.locals.publicOrigin, origin);
      const serialized = JSON.stringify(app.locals.config);
      for (const secret of [
        fixture.env.DB_PASSWORD,
        fixture.env.CHALLENGE_KEY,
        fixture.env.TOTP_ENCRYPTION_KEY,
        fixture.env.THROTTLE_KEY,
      ]) {
        assert.equal(serialized.includes(secret), false);
      }
    });
    await dbPool.closePool();
  });

  it("shares CSRF key material and derives Secure cookies from the composed security configuration", async () => {
    const fixture = await createFixture({
      PUBLIC_ORIGIN: "https://admin.example.test",
    });
    const verifier = createCsrfProtection({ security: fixture.stack.security });
    await withApp(fixture, async ({ baseUrl }) => {
      const bootstrap = await request(baseUrl, {
        originHeader: "https://admin.example.test",
      });
      assert.equal(bootstrap.response.status, 200);
      assert.equal(verifier.verifyToken(bootstrap.csrf.token, "anon"), true);
      assert.equal(bootstrap.csrf.header.includes("Secure"), true);
    });
  });
});

describe("HTTP middleware and route integration", () => {
  it("runs CSRF before express.json and scopes it to /api/v1/auth", async () => {
    const fixture = await createFixture();
    await withApp(fixture, async ({ baseUrl }) => {
      const wrongContentType = await request(baseUrl, {
        method: "POST",
        path: "/api/v1/auth/login",
        body: { email, password },
        originHeader: origin,
        contentType: "text/plain",
      });
      assert.equal(wrongContentType.response.status, 403);
      assert.equal(wrongContentType.body.error.code, "CONTENT_TYPE_INVALID");
      assert.equal(wrongContentType.csrf, null);
      assert.equal(wrongContentType.cookies.length, 0);

      const bootstrap = await request(baseUrl);
      const anonCookie = `${csrfCookieName}=${bootstrap.csrf.token}`;
      const malformedJson = await fetch(`${baseUrl}/api/v1/auth/login`, {
        method: "POST",
        headers: {
          origin,
          "sec-fetch-site": "same-origin",
          "content-type": "application/json",
          cookie: anonCookie,
          "x-csrf-token": bootstrap.csrf.token,
        },
        body: "{",
      });
      assert.equal(malformedJson.status, 400);
      assert.equal((await malformedJson.json()).error.code, "INVALID_JSON");

      const health = await fetch(`${baseUrl}/api/health`);
      assert.equal(health.status, 200);
      assert.equal((await health.json()).status, "ok");

      const unknownApi = await request(baseUrl, {
        method: "POST",
        path: "/api/outside-auth",
        contentType: "text/plain",
      });
      assert.equal(unknownApi.response.status, 404);
      assert.equal(unknownApi.body.error.code, "NOT_FOUND");
    });
  });

  it("enforces Origin, Fetch Metadata and Origin bootstrap on GET /session", async () => {
    const fixture = await createFixture();
    await withApp(fixture, async ({ baseUrl }) => {
      const bootstrap = await request(baseUrl, { originHeader: null });
      assert.equal(bootstrap.response.status, 200);
      assert.equal(bootstrap.body.authenticated, false);
      assert.equal(bootstrap.response.headers.get("cache-control"), "no-store");

      const matching = await request(baseUrl, { originHeader: origin });
      assert.equal(matching.response.status, 200);

      const mismatched = await request(baseUrl, {
        originHeader: "https://evil.example.test",
      });
      assert.equal(mismatched.response.status, 403);
      assert.equal(mismatched.body.error.code, "ORIGIN_INVALID");

      for (const secFetchSite of [null, "cross-site", "same-site", "none"]) {
        const rejected = await request(baseUrl, { secFetchSite });
        assert.equal(rejected.response.status, 403);
        assert.equal(rejected.body.error.code, "FETCH_SITE_INVALID");
      }

      const bootstrapCookie = `${csrfCookieName}=${bootstrap.csrf.token}`;
      for (const entry of [
        { originHeader: null, expected: "ORIGIN_INVALID" },
        {
          originHeader: "https://evil.example.test",
          expected: "ORIGIN_INVALID",
        },
        { secFetchSite: null, expected: "FETCH_SITE_INVALID" },
        { secFetchSite: "cross-site", expected: "FETCH_SITE_INVALID" },
        { contentType: "text/plain", expected: "CONTENT_TYPE_INVALID" },
        { token: null, expected: "CSRF_INVALID" },
      ]) {
        const rejected = await request(baseUrl, {
          method: "POST",
          path: "/api/v1/auth/login",
          body: { email, password },
          cookie: bootstrapCookie,
          token: bootstrap.csrf.token,
          originHeader: origin,
          ...entry,
        });
        assert.equal(rejected.response.status, 403, entry.expected);
        assert.equal(rejected.body.error.code, entry.expected);
        assert.equal(rejected.csrf, null);
      }
    });
  });

  it("asserts deny-by-default behavior on unknown auth-prefix paths", async () => {
    const fixture = await createFixture();
    await withApp(fixture, async ({ baseUrl }) => {
      const withoutSecurityHeaders = await request(baseUrl, {
        method: "POST",
        path: "/api/v1/auth/unknown",
        originHeader: origin,
        secFetchSite: null,
      });
      assert.equal(withoutSecurityHeaders.response.status, 403);
      assert.equal(
        withoutSecurityHeaders.body.error.code,
        "FETCH_SITE_INVALID",
      );

      const bootstrap = await request(baseUrl);
      const withSecurityHeaders = await request(baseUrl, {
        method: "POST",
        path: "/api/v1/auth/unknown",
        originHeader: origin,
        cookie: `${csrfCookieName}=${bootstrap.csrf.token}`,
        token: bootstrap.csrf.token,
      });
      assert.equal(withSecurityHeaders.response.status, 404);
      assert.equal(withSecurityHeaders.body.error.code, "NOT_FOUND");
    });
  });

  it("preserves backward compatibility when auth components are omitted", async () => {
    await withApp(null, async ({ baseUrl }) => {
      const health = await fetch(`${baseUrl}/api/health`);
      assert.equal(health.status, 200);
      assert.equal((await health.json()).status, "ok");

      const session = await request(baseUrl);
      assert.equal(session.response.status, 404);
      assert.equal(session.body.error.code, "NOT_FOUND");
    });
  });
});

describe("full authentication lifecycle", () => {
  it("completes bootstrap, login, TOTP, session, logout and anonymous session", async () => {
    const fixture = await createFixture();
    await withApp(fixture, async ({ baseUrl }) => {
      // 1. GET session bootstrap (absent Origin, same-origin Fetch Metadata).
      const bootstrap = await request(baseUrl, { originHeader: null });
      assert.equal(bootstrap.response.status, 200);
      assert.equal(bootstrap.response.headers.get("cache-control"), "no-store");
      assert.deepEqual(bootstrap.body, {
        authenticated: false,
        session: null,
        csrfToken: bootstrap.csrf.token,
      });
      assert.equal(bootstrap.csrf.header.includes("HttpOnly"), false);
      const anonCsrfCookie = `${csrfCookieName}=${bootstrap.csrf.token}`;

      // 2. POST login with valid synthetic admin credentials.
      const login = await request(baseUrl, {
        method: "POST",
        path: "/api/v1/auth/login",
        body: { email, password },
        originHeader: origin,
        cookie: anonCsrfCookie,
        token: bootstrap.csrf.token,
      });
      assert.equal(login.response.status, 200);
      assert.equal(login.response.headers.get("cache-control"), "no-store");
      assert.equal(typeof login.body.challenge, "string");
      assert.ok(login.body.expiresAt);
      assert.notEqual(login.csrf.token, bootstrap.csrf.token);
      assert.equal(
        login.cookies.some((value) =>
          new RegExp(`^${sessionCookieName}=[A-Za-z0-9]`).test(value),
        ),
        false,
      );
      assert.equal(
        JSON.stringify(login.body).includes(fixture.adminRow.password_hash),
        false,
      );
      const loginCsrfCookie = `${csrfCookieName}=${login.csrf.token}`;

      // 3. Invalid TOTP must not create an authenticated session.
      const badTotp = await request(baseUrl, {
        method: "POST",
        path: "/api/v1/auth/totp-verify",
        body: { challenge: login.body.challenge, code: "000000" },
        originHeader: origin,
        cookie: loginCsrfCookie,
        token: login.csrf.token,
      });
      assert.equal(badTotp.response.status, 401);
      assert.equal(badTotp.body.error.code, "TOTP_INVALID");
      assert.notEqual(badTotp.csrf.token, login.csrf.token);
      assert.equal(
        [...fixture.repositories.sessionRepository.rows.values()].some(
          (row) => row.totpVerifiedAt != null,
        ),
        false,
      );
      const retryCsrfCookie = `${csrfCookieName}=${badTotp.csrf.token}`;

      // 4. Valid TOTP issues the authenticated session after the G4 clear header.
      const verified = await request(baseUrl, {
        method: "POST",
        path: "/api/v1/auth/totp-verify",
        body: {
          challenge: login.body.challenge,
          code: await generateTotpCode(fixture.totpSecret),
        },
        originHeader: origin,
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
      assert.equal(
        JSON.stringify(verified.body).includes(
          fixture.totpSecretBlob.toString("hex"),
        ),
        false,
      );
      assert.equal(
        JSON.stringify(verified.body).includes(fixture.adminRow.password_hash),
        false,
      );
      const sessionHeaders = verified.cookies.filter((value) =>
        value.startsWith(`${sessionCookieName}=`),
      );
      assert.equal(sessionHeaders.length, 2);
      assert.match(sessionHeaders[0], /^visco_session=;.*Max-Age=0/);
      assert.match(sessionHeaders[1], /^visco_session=[A-Za-z0-9]/);
      assert.equal(sessionHeaders[1].includes("HttpOnly"), true);
      assert.equal(sessionHeaders[1].includes("SameSite=Lax"), true);
      assert.equal(verified.cookies[2].includes(`${csrfCookieName}=`), true);
      assert.equal(verified.cookies[2].includes("HttpOnly"), false);
      assert.notEqual(verified.csrf.token, badTotp.csrf.token);
      const sessionCookie = sessionHeaders[1].split(";")[0];
      const authedCsrfCookie = `${csrfCookieName}=${verified.csrf.token}`;

      // 5. Authenticated session retrieval.
      const authedSession = await request(baseUrl, {
        cookie: `${sessionCookie}; ${authedCsrfCookie}`,
      });
      assert.equal(authedSession.response.status, 200);
      assert.equal(authedSession.body.authenticated, true);
      assert.equal(authedSession.body.session.totpVerifiedAt != null, true);
      assert.notEqual(authedSession.csrf.token, verified.csrf.token);
      const currentCsrfCookie = `${csrfCookieName}=${authedSession.csrf.token}`;

      // 6. Logout clears session and rotates CSRF to a fresh anonymous token.
      const logout = await request(baseUrl, {
        method: "POST",
        path: "/api/v1/auth/logout",
        body: {},
        originHeader: origin,
        cookie: `${sessionCookie}; ${currentCsrfCookie}`,
        token: authedSession.csrf.token,
      });
      assert.equal(logout.response.status, 200);
      assert.equal(logout.response.headers.get("cache-control"), "no-store");
      assert.deepEqual(logout.body, {
        authenticated: false,
        session: null,
        csrfToken: logout.csrf.token,
      });
      assert.equal(
        logout.cookies.some((value) =>
          new RegExp(`^${sessionCookieName}=;.*Max-Age=0`).test(value),
        ),
        true,
      );
      assert.equal(logout.csrf.header.includes("HttpOnly"), false);

      // 7. Subsequent session retrieval is anonymous.
      const anonymous = await request(baseUrl, {
        cookie: `${csrfCookieName}=${logout.csrf.token}`,
      });
      assert.equal(anonymous.response.status, 200);
      assert.equal(anonymous.body.authenticated, false);
      assert.equal(anonymous.body.session, null);
    });
  });

  it("returns 429 with Retry-After after five password failures and rotates CSRF", async () => {
    const fixture = await createFixture();
    await withApp(fixture, async ({ baseUrl }) => {
      let csrf = (await request(baseUrl)).csrf;
      let cookie = `${csrfCookieName}=${csrf.token}`;
      for (let attempt = 0; attempt < 5; attempt += 1) {
        const failed = await request(baseUrl, {
          method: "POST",
          path: "/api/v1/auth/login",
          body: { email, password: "wrong-password-15" },
          originHeader: origin,
          cookie,
          token: csrf.token,
        });
        assert.equal(failed.response.status, 401);
        assert.equal(failed.body.error.code, "INVALID_CREDENTIALS");
        assert.notEqual(failed.csrf.token, csrf.token);
        csrf = failed.csrf;
        cookie = `${csrfCookieName}=${csrf.token}`;
      }
      const locked = await request(baseUrl, {
        method: "POST",
        path: "/api/v1/auth/login",
        body: { email, password },
        originHeader: origin,
        cookie,
        token: csrf.token,
      });
      assert.equal(locked.response.status, 429);
      assert.equal(locked.body.error.code, "RATE_LIMITED");
      const retryAfter = Number(locked.response.headers.get("retry-after"));
      assert.ok(retryAfter > 0 && retryAfter <= 900);
      assert.equal(locked.response.headers.get("cache-control"), "no-store");
      assert.notEqual(locked.csrf.token, csrf.token);
    });
  });

  it("asserts F-B4 defensive session clearing without CSRF rotation on rejected headers", async () => {
    const fixture = await createFixture();
    await withApp(fixture, async ({ baseUrl }) => {
      const bootstrap = await request(baseUrl);
      const response = await request(baseUrl, {
        method: "POST",
        path: "/api/v1/auth/login",
        body: { email, password },
        originHeader: "https://evil.example.test",
        cookie: `${csrfCookieName}=${bootstrap.csrf.token}; ${sessionCookieName}=duplicate; ${sessionCookieName}=duplicate`,
        token: bootstrap.csrf.token,
      });
      assert.equal(response.response.status, 403);
      assert.equal(response.body.error.code, "ORIGIN_INVALID");
      assert.equal(
        response.cookies.some((value) =>
          new RegExp(`^${sessionCookieName}=;.*Max-Age=0`).test(value),
        ),
        true,
      );
      assert.equal(response.csrf, null);
    });
  });

  it("invalidates and lazily revokes an authenticated session on administrator deactivation", async () => {
    const fixture = await createFixture();
    await withApp(fixture, async ({ baseUrl }) => {
      const anon = await request(baseUrl, { originHeader: null });
      const login = await request(baseUrl, {
        method: "POST",
        path: "/api/v1/auth/login",
        body: { email, password },
        originHeader: origin,
        cookie: `${csrfCookieName}=${anon.csrf.token}`,
        token: anon.csrf.token,
      });
      const verified = await request(baseUrl, {
        method: "POST",
        path: "/api/v1/auth/totp-verify",
        body: {
          challenge: login.body.challenge,
          code: await generateTotpCode(fixture.totpSecret),
        },
        originHeader: origin,
        cookie: `${csrfCookieName}=${login.csrf.token}`,
        token: login.csrf.token,
      });
      assert.equal(verified.response.status, 200);
      const sessionCookie = verified.cookies
        .find((value) =>
          new RegExp(`^${sessionCookieName}=[A-Za-z0-9]`).test(value),
        )
        .split(";")[0];
      const sessionCsrf = `${csrfCookieName}=${verified.csrf.token}`;

      // Deactivate the administrator while a verified session exists.
      fixture.repositories.sessionRepository.activeAdmins.delete(1);
      fixture.adminRow.is_active = 0;
      fixture.adminRow.deactivated_at = new Date();

      const denied = await request(baseUrl, {
        cookie: `${sessionCookie}; ${sessionCsrf}`,
      });
      assert.equal(denied.response.status, 200);
      assert.equal(denied.body.authenticated, false);
      assert.equal(denied.body.session, null);
      assert.equal(
        denied.cookies.some((value) =>
          new RegExp(`^${sessionCookieName}=;.*Max-Age=0`).test(value),
        ),
        true,
      );
      assert.equal(
        [...fixture.repositories.sessionRepository.rows.values()][0]
          .revokedAt instanceof Date,
        true,
      );

      // Session-bound CSRF token is now rejected (anon binding expected).
      const staleCsrfPost = await request(baseUrl, {
        method: "POST",
        path: "/api/v1/auth/logout",
        body: {},
        originHeader: origin,
        cookie: `${sessionCookie}; ${sessionCsrf}`,
        token: verified.csrf.token,
      });
      assert.equal(staleCsrfPost.response.status, 403);
      assert.equal(staleCsrfPost.body.error.code, "CSRF_INVALID");
      assert.equal(staleCsrfPost.csrf, null);

      // Reactivation must not resurrect the lazily revoked session.
      fixture.repositories.sessionRepository.activeAdmins.add(1);
      fixture.adminRow.is_active = 1;
      fixture.adminRow.deactivated_at = null;
      const afterReactivation = await request(baseUrl, {
        cookie: `${sessionCookie}; ${csrfCookieName}=${denied.csrf.token}`,
      });
      assert.equal(afterReactivation.body.authenticated, false);
    });
  });
});
