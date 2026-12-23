import assert from "node:assert/strict";
import express from "express";
import { describe, it } from "node:test";

import { createApp } from "../../src/app.js";
import { loadConfig } from "../../src/config/index.js";
import { loadSecurityConfig } from "../../src/config/security.js";
import {
  INACTIVITY_TIMEOUT_MS,
  SESSION_COOKIE_NAME,
  buildCookieOptions,
} from "../../src/config/session.js";
import { errorHandler } from "../../src/middleware/errors.js";
import {
  createSessionMiddleware,
  hasVerifiedSession,
} from "../../src/middleware/session.js";
import { hashToken } from "../../src/security/tokens.js";
import {
  generateTotpCode,
  generateTotpSecret,
} from "../../src/security/totp.js";
import { encryptTotpSecret } from "../../src/security/totp-crypto.js";
import { createSessionService } from "../../src/services/session-service.js";
import { startTestApp } from "../support/test-app.js";

function parseTimestamp(value) {
  if (value instanceof Date) {
    return value;
  }
  return new Date(`${String(value).replace(" ", "T")}Z`);
}

/** In-memory repository that applies the same conditional guards as the SQL. */
function createFakeRepository() {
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
      const cutoff = new Date(
        parseTimestamp(nowAt).getTime() - INACTIVITY_TIMEOUT_MS,
      );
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

function createFixture() {
  const security = {
    challengeKey: Buffer.alloc(32, 3),
    totpEncryptionKey: Buffer.alloc(32, 4),
  };
  const repository = createFakeRepository();
  const clock = { current: new Date() };
  const service = createSessionService({
    repository,
    security,
    now: () => clock.current,
  });
  const secret = generateTotpSecret();
  const totpSecretBlob = encryptTotpSecret(
    Buffer.from(secret),
    security.totpEncryptionKey,
  );
  const admin = { id: 1, is_active: 1, totp_enrolled_at: clock.current };
  return { repository, service, clock, secret, totpSecretBlob, admin };
}

async function authenticate(fixture) {
  const issued = await fixture.service.issuePendingChallenge({
    admin: fixture.admin,
  });
  const code = await generateTotpCode(fixture.secret);
  const result = await fixture.service.completeTotp({
    challengeToken: issued.challenge,
    code,
    admin: fixture.admin,
    totpSecretBlob: fixture.totpSecretBlob,
  });
  return { issued, result };
}

async function withSessionServer(fixture, run) {
  const middleware = createSessionMiddleware({
    service: fixture.service,
    cookieOptions: buildCookieOptions(loadSecurityConfig({ NODE_ENV: "test" })),
  });
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", false);
  app.use(middleware);
  app.get("/probe", (request, response) => {
    response.json({
      authenticated: hasVerifiedSession(request.session),
      session: request.session ?? null,
    });
  });
  app.use(errorHandler);

  const server = await new Promise((resolve, reject) => {
    const instance = app.listen(0, "127.0.0.1", () => resolve(instance));
    instance.once("error", reject);
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  try {
    return await run({ baseUrl });
  } finally {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
}

async function probe(baseUrl, cookie) {
  const response = await fetch(`${baseUrl}/probe`, {
    headers: cookie ? { cookie } : {},
  });
  return { response, body: await response.json() };
}

function cookieFor(token) {
  return `${SESSION_COOKIE_NAME}=${token}`;
}

describe("session integration without a live database", () => {
  it("keeps a pending challenge unauthenticated and clears its cookie", async () => {
    const fixture = createFixture();
    const issued = await fixture.service.issuePendingChallenge({
      admin: fixture.admin,
    });

    await withSessionServer(fixture, async ({ baseUrl }) => {
      const { response, body } = await probe(
        baseUrl,
        cookieFor(issued.challenge),
      );

      assert.equal(response.status, 200);
      assert.equal(body.authenticated, false);
      assert.equal(body.session, null);
      assert.match(response.headers.get("set-cookie"), /Max-Age=0/);
      assert.equal(JSON.stringify(body).includes(issued.challenge), false);
    });
  });

  it("authenticates only after TOTP and exposes a safe DTO", async () => {
    const fixture = createFixture();
    const { issued, result } = await authenticate(fixture);

    assert.equal(result.session.totpVerifiedAt != null, true);
    assert.notEqual(result.token, issued.challenge);

    await withSessionServer(fixture, async ({ baseUrl }) => {
      const first = await probe(baseUrl, cookieFor(result.token));
      assert.equal(first.body.authenticated, true);
      assert.deepEqual(Object.keys(first.body.session).sort(), [
        "adminId",
        "expiresAt",
        "id",
        "lastActivityAt",
        "totpVerifiedAt",
      ]);
      assert.equal(JSON.stringify(first.body).includes(result.token), false);
      assert.equal(
        JSON.stringify(first.body).includes(hashToken(result.token)),
        false,
      );
      assert.equal(first.response.headers.get("set-cookie"), null);

      const second = await probe(baseUrl, cookieFor(result.token));
      assert.equal(second.body.authenticated, true);
    });
  });

  it("rejects replay and supports rotation and revocation", async () => {
    const fixture = createFixture();
    const { issued, result } = await authenticate(fixture);
    const code = await generateTotpCode(fixture.secret);
    await assert.rejects(
      () =>
        fixture.service.completeTotp({
          challengeToken: issued.challenge,
          code,
          admin: fixture.admin,
          totpSecretBlob: fixture.totpSecretBlob,
        }),
      (error) => error.code === "CHALLENGE_CONSUMED",
    );

    const rotated = await fixture.service.rotateSession({
      token: result.token,
    });
    assert.notEqual(rotated.token, result.token);

    await withSessionServer(fixture, async ({ baseUrl }) => {
      const oldToken = await probe(baseUrl, cookieFor(result.token));
      assert.equal(oldToken.body.authenticated, false);
      assert.match(oldToken.response.headers.get("set-cookie"), /Max-Age=0/);

      const newToken = await probe(baseUrl, cookieFor(rotated.token));
      assert.equal(newToken.body.authenticated, true);

      assert.equal(
        await fixture.service.revokeSession({ token: rotated.token }),
        true,
      );
      const revoked = await probe(baseUrl, cookieFor(rotated.token));
      assert.equal(revoked.body.authenticated, false);
      assert.match(revoked.response.headers.get("set-cookie"), /Max-Age=0/);
    });
  });

  it("enforces inactivity and absolute expiry boundaries", async () => {
    const fixture = createFixture();
    const { result } = await authenticate(fixture);
    const originalNow = fixture.clock.current;

    await withSessionServer(fixture, async ({ baseUrl }) => {
      fixture.clock.current = new Date(
        originalNow.getTime() + INACTIVITY_TIMEOUT_MS - 1000,
      );
      assert.equal(
        (await probe(baseUrl, cookieFor(result.token))).body.authenticated,
        true,
      );

      fixture.clock.current = new Date(
        originalNow.getTime() + 2 * INACTIVITY_TIMEOUT_MS + 1000,
      );
      assert.equal(
        (await probe(baseUrl, cookieFor(result.token))).body.authenticated,
        false,
      );
    });

    const absolute = createFixture();
    const absoluteAuth = await authenticate(absolute);
    const absoluteIssuedAt = absolute.clock.current;
    absolute.clock.current = new Date(
      absoluteIssuedAt.getTime() + 12 * 60 * 60 * 1000 + 1000,
    );
    // Keep activity fresh so only the absolute limit can reject the session.
    for (const row of absolute.repository.rows.values()) {
      row.lastActivityAt = absolute.clock.current;
    }
    await withSessionServer(absolute, async ({ baseUrl }) => {
      assert.equal(
        (await probe(baseUrl, cookieFor(absoluteAuth.result.token))).body
          .authenticated,
        false,
      );
    });
  });

  it("rejects duplicate cookies", async () => {
    const fixture = createFixture();
    const { result } = await authenticate(fixture);

    await withSessionServer(fixture, async ({ baseUrl }) => {
      const { response, body } = await probe(
        baseUrl,
        `${cookieFor(result.token)}; ${cookieFor(result.token)}`,
      );
      assert.equal(body.authenticated, false);
      assert.match(response.headers.get("set-cookie"), /Max-Age=0/);
    });
  });

  it("preserves health and 404 behaviour and supports injected middleware", async () => {
    await withApp({}, async ({ baseUrl }) => {
      const health = await fetch(`${baseUrl}/api/health`);
      assert.equal(health.status, 200);
      assert.equal(health.headers.get("x-powered-by"), null);
      assert.equal((await health.json()).status, "ok");

      const missing = await fetch(`${baseUrl}/api/does-not-exist`);
      assert.equal(missing.status, 404);
    });

    const config = loadConfig({
      NODE_ENV: "test",
      HOST: "127.0.0.1",
      PORT: "3001",
    });
    let middlewareCalls = 0;
    const app = createApp({
      config,
      session: (request, _response, next) => {
        middlewareCalls += 1;
        request.session = null;
        next();
      },
    });
    const server = await new Promise((resolve, reject) => {
      const instance = app.listen(0, "127.0.0.1", () => resolve(instance));
      instance.once("error", reject);
    });
    try {
      const response = await fetch(
        `http://127.0.0.1:${server.address().port}/api/health`,
      );
      assert.equal(response.status, 200);
      assert.equal(middlewareCalls, 1);
    } finally {
      await new Promise((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      });
    }
  });

  it("revalidates active admin status, clears the cookie and lazily revokes on deactivation", async () => {
    const fixture = createFixture();
    const { result } = await authenticate(fixture);

    await withSessionServer(fixture, async ({ baseUrl }) => {
      assert.equal(
        (await probe(baseUrl, cookieFor(result.token))).body.authenticated,
        true,
      );

      fixture.repository.activeAdmins.delete(1);
      const denied = await probe(baseUrl, cookieFor(result.token));
      assert.equal(denied.body.authenticated, false);
      assert.equal(denied.body.session, null);
      assert.match(denied.response.headers.get("set-cookie"), /Max-Age=0/);

      const rows = [...fixture.repository.rows.values()];
      assert.equal(rows.length, 1);
      assert.equal(rows[0].revokedAt instanceof Date, true);

      // Reactivation must not resurrect the lazily revoked session.
      fixture.repository.activeAdmins.add(1);
      assert.equal(
        (await probe(baseUrl, cookieFor(result.token))).body.authenticated,
        false,
      );
    });
  });

  it("preserves pending challenges and ignores arbitrary tokens during lazy revocation", async () => {
    const fixture = createFixture();
    const issued = await fixture.service.issuePendingChallenge({
      admin: fixture.admin,
    });
    fixture.repository.activeAdmins.delete(1);

    await withSessionServer(fixture, async ({ baseUrl }) => {
      const pending = await probe(baseUrl, cookieFor(issued.challenge));
      assert.equal(pending.body.authenticated, false);
      assert.equal([...fixture.repository.rows.values()][0].revokedAt, null);

      const invalid = await probe(baseUrl, cookieFor("X".repeat(43)));
      assert.equal(invalid.body.authenticated, false);
      assert.equal([...fixture.repository.rows.values()][0].revokedAt, null);
    });
  });
});

async function withApp(options, run) {
  const app = await startTestApp(options);
  try {
    return await run(app);
  } finally {
    await app.close();
  }
}
