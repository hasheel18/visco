import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { createApp } from "../../src/app.js";
import { createAuthStack } from "../../src/config/auth.js";
import { loadConfig } from "../../src/config/index.js";
import { createAdminsRepository } from "../../src/repositories/admins.js";
import { createAdminSessionsRepository } from "../../src/repositories/admin-sessions.js";
import {
  newChallengeId,
  signChallenge,
} from "../../src/security/challenges.js";
import { hashPassword } from "../../src/security/password.js";
import { hashToken } from "../../src/security/tokens.js";
import { generateTotpCode } from "../../src/security/totp.js";
import { decryptTotpSecret } from "../../src/security/totp-crypto.js";

const key = (byte) => Buffer.alloc(32, byte).toString("base64");
const email = "owner@example.test";
const displayName = "Owner";
const password = "correct-horse-battery-staple-15";
const origin = "http://127.0.0.1:5173";
const sessionCookieName = "visco_session";
const csrfCookieName = "visco_csrf";

function env() {
  return {
    NODE_ENV: "test",
    AUTH_ENABLED: "true",
    DB_NAME: "visco_test",
    DB_USER: "synthetic_app_user",
    DB_PASSWORD: "synthetic-local-password",
    DB_HOST: "192.0.2.1",
    DB_PORT: "1",
    DB_CONNECT_TIMEOUT: "1",
    CHALLENGE_KEY: key(3),
    TOTP_ENCRYPTION_KEY: key(4),
    THROTTLE_KEY: key(5),
    PUBLIC_ORIGIN: origin,
    TRUST_PROXY: "false",
  };
}

function utc(value) {
  return new Date(value).toISOString().replace("T", " ").replace("Z", "");
}

function createStores(totpEncryptionKey) {
  const admins = [];
  const sessions = [];
  return { admins, sessions, totpEncryptionKey };
}

function createAdminsStore(stores) {
  const db = (connection) => connection?.stores ?? stores;
  return {
    async countAdmins(connection = null) {
      return db(connection).admins.length;
    },
    async createFirstAdmin(
      { email: value, displayName: name, passwordHash, now },
      connection = null,
    ) {
      const admins = db(connection).admins;
      if (admins.length > 0) {
        throw new Error("An administrator already exists.");
      }
      const row = {
        id: 1,
        email: value,
        display_name: name,
        password_hash: passwordHash,
        totp_secret_encrypted: null,
        totp_enrolled_at: null,
        is_active: 1,
        deactivated_at: null,
        created_at: now,
        updated_at: now,
      };
      admins.push(row);
      return row.id;
    },
    async withFirstAdminLock(callback) {
      return callback(this);
    },
    async findAnyById(id) {
      const row = stores.admins.find((item) => item.id === id);
      return row ? { ...row } : null;
    },
    async findActiveByEmail(value) {
      const row = stores.admins.find(
        (item) =>
          item.email === value &&
          item.is_active === 1 &&
          item.deactivated_at == null,
      );
      return row ? { ...row } : null;
    },
    async findActiveById(id) {
      const row = stores.admins.find(
        (item) =>
          item.id === id && item.is_active === 1 && item.deactivated_at == null,
      );
      return row ? { ...row } : null;
    },
    async savePendingTotpSecret({
      adminId,
      secretBlob,
      now,
      connection = null,
    }) {
      const row = db(connection).admins.find((item) => item.id === adminId);
      if (
        !row ||
        row.is_active !== 1 ||
        row.deactivated_at != null ||
        row.totp_enrolled_at != null ||
        row.totp_secret_encrypted != null
      ) {
        return false;
      }
      row.totp_secret_encrypted = secretBlob;
      row.totp_enrolled_at = null;
      row.updated_at = now;
      return true;
    },
    async confirmTotpEnrollment({ adminId, at, connection = null }) {
      const row = db(connection).admins.find((item) => item.id === adminId);
      if (
        !row ||
        row.is_active !== 1 ||
        row.deactivated_at != null ||
        row.totp_enrolled_at != null ||
        !Buffer.isBuffer(row.totp_secret_encrypted)
      ) {
        return false;
      }
      row.totp_enrolled_at = at;
      row.updated_at = at;
      return true;
    },
  };
}

function createSessionsStore(stores) {
  const db = (connection) => connection?.stores ?? stores;
  return {
    rows: stores.sessions,
    async createPending({
      adminId,
      tokenHash,
      expiresAt,
      lastActivityAt,
      connection = null,
    }) {
      const sessions = db(connection).sessions;
      const id = sessions.length + 1;
      sessions.push({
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
    async findByTokenHash(tokenHash, connection = null) {
      const row = db(connection).sessions.find(
        (item) => item.tokenHash === tokenHash,
      );
      return row ? { ...row } : null;
    },
    async consumePendingByHash({ tokenHash, adminId, at, connection = null }) {
      const row = db(connection).sessions.find(
        (item) =>
          item.tokenHash === tokenHash &&
          item.adminId === adminId &&
          item.totpVerifiedAt == null &&
          item.revokedAt == null &&
          new Date(item.expiresAt).getTime() > new Date(at).getTime(),
      );
      if (!row) {
        return false;
      }
      row.revokedAt = at;
      return true;
    },
    async findActiveSessionByHash({ tokenHash, nowAt, inactivityCutoff }) {
      const row = stores.sessions.find(
        (item) =>
          item.tokenHash === tokenHash &&
          item.revokedAt == null &&
          item.totpVerifiedAt != null &&
          new Date(item.expiresAt).getTime() > new Date(nowAt).getTime() &&
          new Date(item.lastActivityAt).getTime() >=
            new Date(inactivityCutoff).getTime(),
      );
      return row ? { ...row } : null;
    },
    async touchActivity({ id, tokenHash, at, nowAt, inactivityCutoff }) {
      const row = stores.sessions.find(
        (item) =>
          item.id === id &&
          item.tokenHash === tokenHash &&
          item.revokedAt == null &&
          item.totpVerifiedAt != null &&
          new Date(item.expiresAt).getTime() > new Date(nowAt).getTime() &&
          new Date(item.lastActivityAt).getTime() >=
            new Date(inactivityCutoff).getTime(),
      );
      if (!row) {
        return false;
      }
      row.lastActivityAt = new Date(
        Math.max(
          new Date(row.lastActivityAt).getTime(),
          new Date(at).getTime(),
        ),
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
      const row = stores.sessions.find(
        (item) =>
          item.tokenHash === challengeHash &&
          item.adminId === adminId &&
          item.totpVerifiedAt == null &&
          item.revokedAt == null &&
          new Date(item.expiresAt).getTime() > new Date(nowAt).getTime(),
      );
      if (!row) {
        return false;
      }
      row.tokenHash = sessionHash;
      row.totpVerifiedAt = totpVerifiedAt;
      row.lastActivityAt = lastActivityAt;
      row.expiresAt = expiresAt;
      return true;
    },
    async rotate({ id, oldHash, newHash, at, nowAt }) {
      const row = stores.sessions.find(
        (item) =>
          item.id === id &&
          item.tokenHash === oldHash &&
          item.revokedAt == null &&
          item.totpVerifiedAt != null &&
          new Date(item.expiresAt).getTime() > new Date(nowAt).getTime(),
      );
      if (!row) {
        return false;
      }
      row.tokenHash = newHash;
      row.lastActivityAt = at;
      return true;
    },
    async revoke({ id, at }) {
      const row = stores.sessions.find(
        (item) => item.id === id && item.revokedAt == null,
      );
      if (!row) {
        return false;
      }
      row.revokedAt = at;
      return true;
    },
    async revokeAllForAdmin({ adminId, at }) {
      let count = 0;
      for (const row of stores.sessions) {
        if (row.adminId === adminId && row.revokedAt == null) {
          row.revokedAt = at;
          count += 1;
        }
      }
      return count;
    },
    async revokeInactiveByTokenHash({ tokenHash, at }) {
      const row = stores.sessions.find(
        (item) =>
          item.tokenHash === tokenHash &&
          item.revokedAt == null &&
          item.totpVerifiedAt != null &&
          new Date(item.expiresAt).getTime() > new Date(at).getTime(),
      );
      if (!row) {
        return false;
      }
      row.revokedAt = at;
      return true;
    },
  };
}

function createAttemptsStore() {
  const rows = new Map();
  const keyOf = (subject) => `${subject.subjectType}:${subject.subjectHash}`;
  return {
    async getSubjects({ subjects }) {
      return subjects
        .map((subject) => rows.get(keyOf(subject)))
        .filter(Boolean)
        .map((row) => ({ ...row }));
    },
    async recordFailures({ subjects, at }) {
      for (const subject of subjects) {
        const row = rows.get(keyOf(subject));
        rows.set(keyOf(subject), {
          ...subject,
          failedCount: (row?.failedCount ?? 0) + 1,
          windowStartedAt: row?.windowStartedAt ?? at,
          lockedUntil: null,
        });
      }
      return { subjects: [], locked: false, retryAfterSeconds: 0 };
    },
    async resetOnSuccess({ subjects, snapshot, at }) {
      const expected = new Map(snapshot.map((row) => [keyOf(row), row]));
      for (const subject of subjects) {
        if (expected.has(keyOf(subject))) {
          rows.set(keyOf(subject), {
            ...subject,
            failedCount: 0,
            windowStartedAt: at,
            lockedUntil: null,
          });
        }
      }
      return 0;
    },
  };
}

function createFakeTransaction(stores) {
  return {
    async run(callback) {
      const staged = {
        admins: stores.admins.map((row) => ({
          ...row,
          totp_secret_encrypted: Buffer.isBuffer(row.totp_secret_encrypted)
            ? Buffer.from(row.totp_secret_encrypted)
            : null,
        })),
        sessions: stores.sessions.map((row) => ({ ...row })),
      };
      await callback({ stores: staged });
      stores.admins.length = 0;
      stores.admins.push(...staged.admins);
      stores.sessions.length = 0;
      stores.sessions.push(...staged.sessions);
    },
  };
}

async function createFixture() {
  const configuration = env();
  const stores = createStores(configuration.TOTP_ENCRYPTION_KEY);
  const adminsRepository = createAdminsStore(stores);
  const sessionRepository = createSessionsStore(stores);
  const attemptsRepository = createAttemptsStore();
  const passwordHash = await hashPassword(password);
  const now = new Date();
  const adminId = await adminsRepository.createFirstAdmin({
    email,
    displayName,
    passwordHash,
    now,
  });
  const issuedSeconds = Math.floor(now.getTime() / 1000);
  const expiresSeconds = issuedSeconds + 300;
  const invitation = signChallenge(
    {
      p: "initial_enrollment",
      a: adminId,
      j: newChallengeId(),
      iat: issuedSeconds,
      exp: expiresSeconds,
    },
    Buffer.from(configuration.CHALLENGE_KEY, "base64"),
  );
  await sessionRepository.createPending({
    adminId,
    tokenHash: hashToken(invitation),
    expiresAt: new Date(expiresSeconds * 1000),
    lastActivityAt: new Date(issuedSeconds * 1000),
  });
  const fakeTransaction = createFakeTransaction(stores);
  const stack = createAuthStack({
    env: configuration,
    repositories: { adminsRepository, attemptsRepository, sessionRepository },
    transaction: (callback) => fakeTransaction.run(callback),
  });
  return {
    configuration,
    stores,
    adminsRepository,
    sessionRepository,
    fakeTransaction,
    stack,
    invitation,
    adminId,
  };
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
    security: fixture.stack.security,
    session: fixture.stack.sessionMiddleware,
    csrf: fixture.stack.csrfMiddleware,
    authRouter: fixture.stack.authRouter,
  });
  const server = await new Promise((resolve, reject) => {
    const instance = app.listen(0, "127.0.0.1", () => resolve(instance));
    instance.once("error", reject);
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  try {
    await run({ baseUrl });
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
}

async function call(
  baseUrl,
  {
    method = "GET",
    path = "/api/v1/auth/session",
    body,
    cookie,
    token,
    originHeader = origin,
    secFetchSite = "same-origin",
  } = {},
) {
  const headers = {};
  if (originHeader !== null) {
    headers.origin = originHeader;
  }
  if (secFetchSite !== null) {
    headers["sec-fetch-site"] = secFetchSite;
  }
  if (method === "POST") {
    headers["content-type"] = "application/json";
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
    body: method === "POST" ? JSON.stringify(body ?? {}) : undefined,
  });
  return {
    response,
    body: await response.json(),
    csrf: csrfFrom(response),
    cookies: response.headers.getSetCookie(),
  };
}

describe("first-admin repository SQL", () => {
  it("uses atomic conditional insert, single-use pending consumption and enrollment guards", async () => {
    const calls = [];
    const connection = {
      async query(sql, params) {
        calls.push({ sql, params });
        if (sql.includes("SELECT COUNT(*)")) {
          return [[{ total: "0" }], []];
        }
        return [{ affectedRows: 1, insertId: 7 }, []];
      },
    };
    const admins = createAdminsRepository({ options: { connection } });
    const sessions = createAdminSessionsRepository({ options: { connection } });
    const now = new Date("2026-12-24T10:00:00.000Z");
    const hash = "a".repeat(64);

    assert.equal(await admins.countAdmins(), 0);
    assert.equal(
      await admins.createFirstAdmin({
        email,
        displayName,
        passwordHash: "argon2id-hash",
        now,
      }),
      7,
    );
    assert.equal(
      calls[1].sql.includes("WHERE NOT EXISTS (SELECT 1 FROM admins)"),
      true,
    );
    assert.equal(calls[1].params[0], email);
    assert.equal(calls[1].params[2], "argon2id-hash");

    assert.equal(
      await admins.savePendingTotpSecret({
        adminId: 7,
        secretBlob: Buffer.from("encrypted"),
        now,
      }),
      true,
    );
    assert.equal(calls[2].sql.includes("totp_enrolled_at IS NULL"), true);
    assert.equal(calls[2].sql.includes("totp_secret_encrypted IS NULL"), true);
    assert.equal(Buffer.isBuffer(calls[2].params[0]), true);

    assert.equal(
      await admins.confirmTotpEnrollment({ adminId: 7, at: now }),
      true,
    );
    assert.equal(
      calls[3].sql.includes("totp_secret_encrypted IS NOT NULL"),
      true,
    );
    assert.equal(calls[3].params[0], utc(now));

    assert.equal(
      await sessions.consumePendingByHash({
        tokenHash: hash,
        adminId: 7,
        at: now,
      }),
      true,
    );
    assert.equal(calls[4].sql.includes("SET revoked_at = ?"), true);
    assert.equal(calls[4].sql.includes("totp_verified_at IS NULL"), true);
    assert.equal(calls[4].sql.includes("revoked_at IS NULL"), true);
    assert.equal(calls[4].sql.includes("expires_at > ?"), true);
    assert.deepEqual(calls[4].params, [utc(now), hash, 7, utc(now)]);
  });

  it("serializes first-admin creation with a named advisory lock and fails closed on lock timeout", async () => {
    let acquired = 1;
    const calls = [];
    const connection = {
      async query(sql, params) {
        calls.push({ sql, params });
        if (sql.includes("GET_LOCK")) {
          return [[{ acquired }], []];
        }
        if (sql.includes("COUNT(*)")) {
          return [[{ total: "0" }], []];
        }
        return [{ affectedRows: 1, insertId: 9 }, []];
      },
      release() {
        calls.push({ kind: "release" });
      },
    };
    let getConnectionCalls = 0;
    const admins = createAdminsRepository({
      options: {
        connection: {
          async query(sql, params) {
            calls.push({ sql, params });
            if (sql.includes("GET_LOCK")) {
              return [[{ acquired }], []];
            }
            if (sql.includes("RELEASE_LOCK")) {
              calls.push({ sql, params });
              return [[{ released: 1 }], []];
            }
            return connection.query(sql, params);
          },
        },
      },
    });

    const adminId = await admins.withFirstAdminLock(async (locked) => {
      assert.equal(await locked.countAdmins(), 0);
      return locked.createFirstAdmin({
        email,
        displayName,
        passwordHash: "argon2id-hash",
        now: new Date("2026-12-24T10:00:00.000Z"),
      });
    });
    assert.equal(adminId, 9);
    const sqlCalls = calls.map((call) => call.sql).filter(Boolean);
    assert.equal(
      sqlCalls.some((sql) => sql.includes("GET_LOCK('visco_first_admin', 5)")),
      true,
    );
    assert.equal(
      sqlCalls.some((sql) => sql.includes("SELECT COUNT(*) AS total")),
      true,
    );
    assert.equal(
      sqlCalls.some((sql) =>
        sql.includes("WHERE NOT EXISTS (SELECT 1 FROM admins)"),
      ),
      true,
    );
    assert.equal(
      sqlCalls.some((sql) => sql.includes("RELEASE_LOCK('visco_first_admin')")),
      true,
    );
    assert.equal(
      sqlCalls.indexOf(
        sqlCalls.find((sql) =>
          sql.includes("WHERE NOT EXISTS (SELECT 1 FROM admins)"),
        ),
      ) <
        sqlCalls.indexOf(
          sqlCalls.find((sql) =>
            sql.includes("RELEASE_LOCK('visco_first_admin')"),
          ),
        ),
      true,
    );

    acquired = 0;
    calls.length = 0;
    await assert.rejects(
      () => admins.withFirstAdminLock(async () => "unreachable"),
      /Could not acquire first-admin lock/,
    );
    assert.equal(
      calls.some((call) => call.sql?.includes("RELEASE_LOCK")),
      false,
    );
    assert.equal(getConnectionCalls, 0);
  });
});

describe("first-admin enrollment and login lifecycle", () => {
  it("completes single-use enrollment, normal login, logout and rejects replays without exposing secrets", async () => {
    const fixture = await createFixture();
    await withApp(fixture, async ({ baseUrl }) => {
      const bootstrap = await call(baseUrl);
      assert.equal(bootstrap.response.status, 200);
      // Wrong password or wrong email cannot use the invitation.
      let currentToken = bootstrap.csrf.token;
      for (const entry of [
        { token: fixture.invitation, email, password: "wrong-password-15" },
        { token: fixture.invitation, email: "other@example.test", password },
        { token: "X".repeat(80), email, password },
      ]) {
        const bad = await call(baseUrl, {
          method: "POST",
          path: "/api/v1/auth/enrollment/start",
          body: entry,
          cookie: `${csrfCookieName}=${currentToken}`,
          token: currentToken,
        });
        assert.equal(bad.response.status, 401);
        assert.equal(bad.body.error.code, "ENROLLMENT_INVALID");
        assert.notEqual(bad.csrf.token, currentToken);
        currentToken = bad.csrf.token;
      }

      // Invitation remains unconsumed after invalid attempts.
      const start = await call(baseUrl, {
        method: "POST",
        path: "/api/v1/auth/enrollment/start",
        body: { token: fixture.invitation, email, password },
        cookie: `${csrfCookieName}=${currentToken}`,
        token: currentToken,
      });
      assert.equal(start.response.status, 200);
      assert.equal(typeof start.body.confirmChallenge, "string");
      assert.equal(start.body.otpauthUri.startsWith("otpauth://totp/"), true);
      assert.equal(start.body.qrSvg.includes("<svg"), true);
      const serializedStart = JSON.stringify(start.body);
      assert.equal(
        serializedStart.includes(fixture.stores.admins[0].password_hash),
        false,
      );
      assert.equal(
        serializedStart.includes(
          fixture.stores.admins[0].totp_secret_encrypted.toString("hex"),
        ),
        false,
      );
      assert.equal(fixture.stores.admins[0].totp_enrolled_at, null);

      // Invitation is single-use.
      const replayInvite = await call(baseUrl, {
        method: "POST",
        path: "/api/v1/auth/enrollment/start",
        body: { token: fixture.invitation, email, password },
        cookie: `${csrfCookieName}=${start.csrf.token}`,
        token: start.csrf.token,
      });
      assert.equal(replayInvite.response.status, 401);
      assert.equal(replayInvite.body.error.code, "ENROLLMENT_INVALID");

      const secret = decryptTotpSecret(
        fixture.stores.admins[0].totp_secret_encrypted,
        Buffer.from(fixture.configuration.TOTP_ENCRYPTION_KEY, "base64"),
      ).toString("utf8");
      const startCookie = `${csrfCookieName}=${start.csrf.token}`;

      const badCode = await call(baseUrl, {
        method: "POST",
        path: "/api/v1/auth/enrollment/verify",
        body: { confirmChallenge: start.body.confirmChallenge, code: "000000" },
        cookie: startCookie,
        token: start.csrf.token,
      });
      assert.equal(badCode.response.status, 401);
      assert.equal(badCode.body.error.code, "TOTP_INVALID");
      assert.equal(fixture.stores.admins[0].totp_enrolled_at, null);

      const verify = await call(baseUrl, {
        method: "POST",
        path: "/api/v1/auth/enrollment/verify",
        body: {
          confirmChallenge: start.body.confirmChallenge,
          code: await generateTotpCode(secret),
        },
        cookie: `${csrfCookieName}=${badCode.csrf.token}`,
        token: badCode.csrf.token,
      });
      assert.equal(verify.response.status, 200);
      assert.deepEqual(verify.body, {
        enrolled: true,
        csrfToken: verify.csrf.token,
      });
      assert.ok(fixture.stores.admins[0].totp_enrolled_at instanceof Date);

      // Confirm challenge cannot be reused.
      const replayConfirm = await call(baseUrl, {
        method: "POST",
        path: "/api/v1/auth/enrollment/verify",
        body: {
          confirmChallenge: start.body.confirmChallenge,
          code: await generateTotpCode(secret),
        },
        cookie: `${csrfCookieName}=${verify.csrf.token}`,
        token: verify.csrf.token,
      });
      assert.equal(replayConfirm.response.status, 401);
      assert.equal(replayConfirm.body.error.code, "ENROLLMENT_INVALID");

      // Normal login + TOTP + logout flow.
      const login = await call(baseUrl, {
        method: "POST",
        path: "/api/v1/auth/login",
        body: { email, password },
        cookie: `${csrfCookieName}=${replayConfirm.csrf.token}`,
        token: replayConfirm.csrf.token,
      });
      assert.equal(login.response.status, 200);
      const totp = await call(baseUrl, {
        method: "POST",
        path: "/api/v1/auth/totp-verify",
        body: {
          challenge: login.body.challenge,
          code: await generateTotpCode(secret),
        },
        cookie: `${csrfCookieName}=${login.csrf.token}`,
        token: login.csrf.token,
      });
      assert.equal(totp.response.status, 200);
      const sessionCookie = totp.cookies
        .find((value) =>
          new RegExp(`^${sessionCookieName}=[A-Za-z0-9]`).test(value),
        )
        .split(";")[0];
      const authed = await call(baseUrl, {
        cookie: `${sessionCookie}; ${csrfCookieName}=${totp.csrf.token}`,
      });
      assert.equal(authed.body.authenticated, true);
      const logout = await call(baseUrl, {
        method: "POST",
        path: "/api/v1/auth/logout",
        body: {},
        originHeader: origin,
        cookie: `${sessionCookie}; ${csrfCookieName}=${authed.csrf.token}`,
        token: authed.csrf.token,
      });
      assert.equal(logout.response.status, 200);
    });
  });

  it("enforces CSRF, Origin and Fetch Metadata on enrollment endpoints", async () => {
    const fixture = await createFixture();
    await withApp(fixture, async ({ baseUrl }) => {
      const bootstrap = await call(baseUrl);
      const cookie = `${csrfCookieName}=${bootstrap.csrf.token}`;
      for (const entry of [
        { originHeader: null, expected: "ORIGIN_INVALID" },
        { secFetchSite: "cross-site", expected: "FETCH_SITE_INVALID" },
        { token: null, expected: "CSRF_INVALID" },
      ]) {
        const rejected = await call(baseUrl, {
          method: "POST",
          path: "/api/v1/auth/enrollment/start",
          body: { token: fixture.invitation, email, password },
          cookie,
          token: bootstrap.csrf.token,
          ...entry,
        });
        assert.equal(rejected.response.status, 403, entry.expected);
        assert.equal(rejected.body.error.code, entry.expected);
        assert.equal(rejected.csrf, null);
      }
    });
  });

  it("rolls back invitation consumption and secret storage when enrollment start fails", async () => {
    const fixture = await createFixture();
    const originalCreatePending = fixture.sessionRepository.createPending.bind(
      fixture.sessionRepository,
    );
    let transactionalCreates = 0;
    fixture.sessionRepository.createPending = async (input) => {
      if (input.connection) {
        transactionalCreates += 1;
        if (transactionalCreates === 1) {
          throw new Error("Simulated confirmation-challenge failure.");
        }
      }
      return originalCreatePending(input);
    };

    await withApp(fixture, async ({ baseUrl }) => {
      const bootstrap = await call(baseUrl);
      const failed = await call(baseUrl, {
        method: "POST",
        path: "/api/v1/auth/enrollment/start",
        body: { token: fixture.invitation, email, password },
        cookie: `${csrfCookieName}=${bootstrap.csrf.token}`,
        token: bootstrap.csrf.token,
      });
      assert.equal(failed.response.status, 500);
      assert.equal(fixture.stores.admins[0].totp_secret_encrypted, null);
      const invitationRow = fixture.stores.sessions.find(
        (row) => row.tokenHash === hashToken(fixture.invitation),
      );
      assert.equal(invitationRow.revokedAt, null);
      assert.equal(fixture.stores.sessions.length, 1);
    });
  });

  it("rolls back enrollment confirmation when confirmation-challenge consumption fails", async () => {
    const fixture = await createFixture();
    await withApp(fixture, async ({ baseUrl }) => {
      const bootstrap = await call(baseUrl);
      const start = await call(baseUrl, {
        method: "POST",
        path: "/api/v1/auth/enrollment/start",
        body: { token: fixture.invitation, email, password },
        cookie: `${csrfCookieName}=${bootstrap.csrf.token}`,
        token: bootstrap.csrf.token,
      });
      assert.equal(start.response.status, 200);

      const originalConsume =
        fixture.sessionRepository.consumePendingByHash.bind(
          fixture.sessionRepository,
        );
      const confirmHash = hashToken(start.body.confirmChallenge);
      fixture.sessionRepository.consumePendingByHash = async (input) => {
        if (input.connection && input.tokenHash === confirmHash) {
          throw new Error("Simulated confirm-challenge consumption failure.");
        }
        return originalConsume(input);
      };

      const secret = decryptTotpSecret(
        fixture.stores.admins[0].totp_secret_encrypted,
        Buffer.from(fixture.configuration.TOTP_ENCRYPTION_KEY, "base64"),
      ).toString("utf8");
      const failed = await call(baseUrl, {
        method: "POST",
        path: "/api/v1/auth/enrollment/verify",
        body: {
          confirmChallenge: start.body.confirmChallenge,
          code: await generateTotpCode(secret),
        },
        cookie: `${csrfCookieName}=${start.csrf.token}`,
        token: start.csrf.token,
      });
      assert.equal(failed.response.status, 500);
      assert.equal(fixture.stores.admins[0].totp_enrolled_at, null);
      const confirmRow = fixture.stores.sessions.find(
        (row) => row.tokenHash === confirmHash,
      );
      assert.equal(confirmRow.revokedAt, null);
    });
  });
});
