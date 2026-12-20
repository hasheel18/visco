import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { loadSecurityConfig } from "../../src/config/security.js";
import { SESSION_COOKIE_NAME } from "../../src/config/session.js";
import {
  createSessionMiddleware,
  hasVerifiedSession,
} from "../../src/middleware/session.js";

const token = "T".repeat(43);
const key = Buffer.alloc(32, 5).toString("base64");

function productionSecurity() {
  return loadSecurityConfig({
    NODE_ENV: "production",
    PUBLIC_ORIGIN: "https://visco.example",
    TOTP_ENCRYPTION_KEY: key,
    CHALLENGE_KEY: key,
    THROTTLE_KEY: key,
  });
}
const verified = Object.freeze({
  id: 9,
  adminId: 1,
  totpVerifiedAt: new Date("2026-12-20T09:00:00.000Z"),
  lastActivityAt: new Date("2026-12-20T09:30:00.000Z"),
  expiresAt: new Date("2026-12-20T21:00:00.000Z"),
});

function createResponse() {
  const headers = new Map();
  return {
    headers,
    setHeader(name, value) {
      headers.set(name.toLowerCase(), value);
    },
    getHeader(name) {
      return headers.get(name.toLowerCase());
    },
  };
}

async function run(middleware, cookie) {
  const request = { headers: cookie ? { cookie } : {} };
  const response = createResponse();
  let nextCalls = 0;
  let nextError = null;
  let resolveNext;
  const completed = new Promise((resolve) => {
    resolveNext = resolve;
  });
  middleware(request, response, (error) => {
    nextCalls += 1;
    nextError = error ?? null;
    resolveNext();
  });
  await completed;
  return {
    request,
    response,
    getNextCalls: () => nextCalls,
    getNextError: () => nextError,
  };
}

describe("session middleware", () => {
  it("does not touch cookies when no session cookie is present", async () => {
    const middleware = createSessionMiddleware({
      service: { resolve: async () => verified },
    });
    const { request, response, getNextCalls } = await run(middleware, null);

    assert.equal(request.session, null);
    assert.equal(response.getHeader("set-cookie"), undefined);
    assert.equal(getNextCalls(), 1);
  });

  it("attaches only the safe verified session DTO", async () => {
    const middleware = createSessionMiddleware({
      service: { resolve: async () => verified },
    });
    const { request, response, getNextCalls } = await run(
      middleware,
      `${SESSION_COOKIE_NAME}=${token}`,
    );

    assert.deepEqual(request.session, verified);
    assert.equal(hasVerifiedSession(request.session), true);
    assert.equal(response.getHeader("set-cookie"), undefined);
    assert.equal(getNextCalls(), 1);
    const serialized = JSON.stringify(request.session);
    assert.equal(serialized.includes(token), false);
    assert.equal(serialized.includes("hash"), false);
    assert.deepEqual(Object.keys(request.session).sort(), [
      "adminId",
      "expiresAt",
      "id",
      "lastActivityAt",
      "totpVerifiedAt",
    ]);
  });

  it("clears the cookie for invalid, revoked or pending sessions", async () => {
    const pending = { ...verified, totpVerifiedAt: null };

    for (const resolved of [null, undefined, pending]) {
      const middleware = createSessionMiddleware({
        service: { resolve: async () => resolved },
      });
      const { request, response, getNextCalls } = await run(
        middleware,
        `${SESSION_COOKIE_NAME}=${token}`,
      );

      assert.equal(request.session, null);
      assert.equal(hasVerifiedSession(request.session), false);
      assert.match(response.getHeader("set-cookie"), /Max-Age=0/);
      assert.equal(response.getHeader("set-cookie").includes(token), false);
      assert.equal(getNextCalls(), 1);
    }
  });

  it("treats a malformed or duplicate cookie as unauthenticated", async () => {
    const middleware = createSessionMiddleware({
      service: {
        resolve: async () => {
          throw new Error("resolve must not be called");
        },
      },
    });

    for (const cookie of [
      `${SESSION_COOKIE_NAME}=short`,
      `${SESSION_COOKIE_NAME}=${token}; ${SESSION_COOKIE_NAME}=${"B".repeat(43)}`,
    ]) {
      const { request, response } = await run(middleware, cookie);

      assert.equal(request.session, null);
      assert.match(response.getHeader("set-cookie"), /Max-Age=0/);
    }
  });

  it("passes service failures to the error handler", async () => {
    const failure = new Error("database unavailable");
    const middleware = createSessionMiddleware({
      service: {
        resolve: async () => {
          throw failure;
        },
      },
    });
    const { request, response, getNextCalls, getNextError } = await run(
      middleware,
      `${SESSION_COOKIE_NAME}=${token}`,
    );

    assert.equal(getNextCalls(), 1);
    assert.equal(getNextError(), failure);
    assert.equal(request.session, undefined);
    assert.equal(response.getHeader("set-cookie"), undefined);
  });

  it("requires a session service and exposes the verification predicate", () => {
    assert.throws(() => createSessionMiddleware({}));
    assert.equal(hasVerifiedSession(null), false);
    assert.equal(hasVerifiedSession(verified), true);
  });

  it("forces Secure cookies from validated production security", async () => {
    const middleware = createSessionMiddleware({
      service: { resolve: async () => null },
      security: productionSecurity(),
    });

    const { request, response } = await run(
      middleware,
      `${SESSION_COOKIE_NAME}=${token}`,
    );
    const cookie = response.getHeader("set-cookie");

    assert.equal(request.session, null);
    assert.match(cookie, /; Secure/);
    assert.match(cookie, /HttpOnly/);
    assert.match(cookie, /SameSite=Lax/);
    assert.match(cookie, /; Max-Age=0$/);
    assert.equal(cookie.includes("Domain="), false);
    assert.equal(cookie.includes("Expires="), false);
  });

  it("rejects insecure explicit options under an https origin", () => {
    assert.throws(
      () =>
        createSessionMiddleware({
          service: { resolve: async () => null },
          security: productionSecurity(),
          cookieOptions: {
            path: "/",
            httpOnly: true,
            sameSite: "lax",
            secure: false,
          },
        }),
      { message: "Secure cookies are required for an https PUBLIC_ORIGIN." },
    );
  });
});
