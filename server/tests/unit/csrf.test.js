import assert from "node:assert/strict";
import express from "express";
import { describe, it } from "node:test";

import { buildCookieOptions } from "../../src/config/session.js";
import { errorHandler } from "../../src/middleware/errors.js";
import {
  createCsrfProtection,
  CSRF_COOKIE_NAME,
  CSRF_HEADER_NAME,
} from "../../src/middleware/csrf.js";
import {
  createSessionMiddleware,
  hasVerifiedSession,
} from "../../src/middleware/session.js";

const challengeKey = Buffer.alloc(32, 9);
const security = {
  challengeKey,
  publicOrigin: "http://127.0.0.1:5173",
  trustProxy: false,
};
const verifiedSession = Object.freeze({
  id: 42,
  adminId: 1,
  totpVerifiedAt: new Date("2026-12-20T10:00:00.000Z"),
  lastActivityAt: new Date("2026-12-20T10:00:00.000Z"),
  expiresAt: new Date("2026-12-20T22:00:00.000Z"),
});

function headersFor({
  method = "POST",
  origin = security.publicOrigin,
  secFetchSite = "same-origin",
  contentType = "application/json",
  token,
  cookie,
} = {}) {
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
  if (token !== undefined && token !== null) {
    headers[CSRF_HEADER_NAME] = token;
  }
  if (cookie) {
    headers.cookie = cookie;
  }
  return headers;
}

function csrfCookieFrom(response) {
  const cookies = response.headers.getSetCookie();
  const entry = cookies.find((value) =>
    value.startsWith(`${CSRF_COOKIE_NAME}=`),
  );
  return entry
    ? {
        header: entry,
        token: entry.split(";")[0].slice(`${CSRF_COOKIE_NAME}=`.length),
      }
    : null;
}

async function withCsrfServer({ config = security, session = null, run }) {
  const csrf = createCsrfProtection({ security: config });
  const app = express();
  app.disable("x-powered-by");
  app.use(
    createSessionMiddleware({
      service: {
        resolve: async (token) =>
          token === "valid-session-token" ? session : null,
      },
      security: config,
      cookieOptions: buildCookieOptions(config),
    }),
  );
  app.use(csrf.middleware);
  app.use(express.json({ limit: "100kb" }));
  app.get("/probe", (request, response) => {
    const csrfToken = csrf.rotate(response, request.session);
    response.status(200).json({
      authenticated: hasVerifiedSession(request.session),
      session: request.session ?? null,
      csrfToken,
    });
  });
  app.post("/probe", (request, response) => {
    const csrfToken = csrf.rotate(response, request.session);
    response.status(200).json({ ok: true, csrfToken });
  });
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

async function getInitialToken(baseUrl, cookie = null) {
  const response = await fetch(`${baseUrl}/probe`, {
    headers: headersFor({ method: "GET", cookie }),
  });
  assert.equal(response.status, 200);
  const cookieEntry = csrfCookieFrom(response);
  assert.ok(cookieEntry);
  const body = await response.json();
  assert.equal(body.csrfToken, cookieEntry.token);
  return { response, body, cookie: cookieEntry };
}

describe("CSRF protection", () => {
  it("issues HMAC double-submit tokens with domain-separated bindings", () => {
    const csrf = createCsrfProtection({ security });
    const anonymous = csrf.issueToken();
    const authenticated = csrf.issueToken({ session: verifiedSession });

    assert.match(anonymous.token, /^[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{43}$/);
    assert.equal(anonymous.binding, "anon");
    assert.equal(authenticated.binding, "session:42");
    assert.equal(csrf.verifyToken(anonymous.token, "anon"), true);
    assert.equal(csrf.verifyToken(anonymous.token, "session:42"), false);
    assert.equal(csrf.verifyToken(authenticated.token, "session:42"), true);
    assert.equal(csrf.verifyToken(authenticated.token, "anon"), false);

    const [nonce, mac] = anonymous.token.split(".");
    const tampered = `${nonce}.${`A`.repeat(42)}${mac[43] === "A" ? "B" : "A"}`;
    assert.equal(csrf.verifyToken(tampered, "anon"), false);
    assert.equal(
      csrf.verifyToken(`${nonce.slice(0, -1)}X.${mac}`, "anon"),
      false,
    );
    assert.equal(csrf.verifyToken("short", "anon"), false);
  });

  it("fails closed when the key or origin is missing or invalid", () => {
    assert.throws(() =>
      createCsrfProtection({
        security: { challengeKey: null, publicOrigin: "http://127.0.0.1:5173" },
      }),
    );
    assert.throws(() =>
      createCsrfProtection({
        security: {
          challengeKey: Buffer.alloc(16),
          publicOrigin: "http://127.0.0.1:5173",
        },
      }),
    );
    assert.throws(() =>
      createCsrfProtection({ security: { challengeKey, publicOrigin: "" } }),
    );
  });

  it("issues a non-HttpOnly session-scoped CSRF cookie with Secure from https origin", async () => {
    await withCsrfServer({
      run: async ({ baseUrl }) => {
        const { response, body } = await getInitialToken(baseUrl);
        assert.equal(response.headers.get("cache-control"), "no-store");
        assert.equal(body.authenticated, false);
        const header = csrfCookieFrom(response).header;
        assert.equal(
          header.includes(`${CSRF_COOKIE_NAME}=${body.csrfToken}`),
          true,
        );
        assert.equal(header.includes("Path=/"), true);
        assert.equal(header.includes("SameSite=Lax"), true);
        assert.equal(header.includes("HttpOnly"), false);
        assert.equal(header.includes("Secure"), false);
        assert.equal(header.includes("Max-Age"), false);
      },
    });

    const httpsSecurity = {
      ...security,
      publicOrigin: "https://admin.example.test",
    };
    await withCsrfServer({
      config: httpsSecurity,
      run: async ({ baseUrl }) => {
        const response = await fetch(`${baseUrl}/probe`, {
          headers: headersFor({
            method: "GET",
            origin: httpsSecurity.publicOrigin,
          }),
        });
        assert.equal(response.status, 200);
        const header = csrfCookieFrom(response).header;
        assert.equal(header.includes("Secure"), true);
        assert.equal(header.includes("HttpOnly"), false);
      },
    });
  });

  it("allows absent Origin on GET, requires exact Origin otherwise and on all POSTs", async () => {
    await withCsrfServer({
      run: async ({ baseUrl }) => {
        const absent = await fetch(`${baseUrl}/probe`, {
          headers: headersFor({ method: "GET", origin: null }),
        });
        assert.equal(absent.status, 200);
        assert.equal(absent.headers.get("cache-control"), "no-store");
        assert.ok(csrfCookieFrom(absent));

        const matching = await fetch(`${baseUrl}/probe`, {
          headers: headersFor({ method: "GET", origin: security.publicOrigin }),
        });
        assert.equal(matching.status, 200);
        assert.ok(csrfCookieFrom(matching));

        for (const origin of [
          "http://127.0.0.1:5173/",
          "https://127.0.0.1:5173",
          "http://localhost:5173",
          "null",
          "",
          `${security.publicOrigin}, ${security.publicOrigin}`,
          `${security.publicOrigin}, http://evil.example.test`,
        ]) {
          for (const method of ["GET", "POST"]) {
            const response = await fetch(`${baseUrl}/probe`, {
              method,
              headers: headersFor({ method, origin }),
              body: method === "POST" ? "{}" : undefined,
            });
            assert.equal(response.status, 403, `${method} ${origin}`);
            assert.equal((await response.json()).error.code, "ORIGIN_INVALID");
            assert.equal(response.headers.getSetCookie().length, 0);
            assert.equal(response.headers.get("cache-control"), "no-store");
          }
        }

        const missingPostOrigin = await fetch(`${baseUrl}/probe`, {
          method: "POST",
          headers: headersFor({ method: "POST", origin: null }),
          body: "{}",
        });
        assert.equal(missingPostOrigin.status, 403);
        assert.equal(
          (await missingPostOrigin.json()).error.code,
          "ORIGIN_INVALID",
        );
        assert.equal(missingPostOrigin.headers.getSetCookie().length, 0);
      },
    });
  });

  it("requires Sec-Fetch-Site: same-origin on all four endpoint classes", async () => {
    await withCsrfServer({
      run: async ({ baseUrl }) => {
        for (const secFetchSite of [
          null,
          "same-site",
          "cross-site",
          "none",
          "SAME-ORIGIN",
        ]) {
          for (const method of ["GET", "POST"]) {
            const response = await fetch(`${baseUrl}/probe`, {
              method,
              headers: headersFor({ method, secFetchSite }),
              body: method === "POST" ? "{}" : undefined,
            });
            assert.equal(response.status, 403);
            assert.equal(
              (await response.json()).error.code,
              "FETCH_SITE_INVALID",
            );
            assert.equal(response.headers.getSetCookie().length, 0);
          }
        }
      },
    });
  });

  it("requires JSON Content-Type on POST requests", async () => {
    await withCsrfServer({
      run: async ({ baseUrl }) => {
        for (const contentType of [
          null,
          "text/plain",
          "application/x-www-form-urlencoded",
          "multipart/form-data; boundary=x",
          "application/json; charset=iso-8859-1",
        ]) {
          const response = await fetch(`${baseUrl}/probe`, {
            method: "POST",
            headers: headersFor({ contentType }),
            body: "{}",
          });
          assert.equal(response.status, 403);
          assert.equal(
            (await response.json()).error.code,
            "CONTENT_TYPE_INVALID",
          );
          assert.equal(response.headers.getSetCookie().length, 0);
        }
        const { cookie } = await getInitialToken(baseUrl);
        for (const contentType of [
          "application/json",
          "application/json; charset=utf-8",
          "APPLICATION/JSON; CHARSET=UTF-8",
        ]) {
          const response = await fetch(`${baseUrl}/probe`, {
            method: "POST",
            headers: headersFor({
              contentType,
              token: cookie.token,
              cookie: `${CSRF_COOKIE_NAME}=${cookie.token}`,
            }),
            body: "{}",
          });
          assert.equal(response.status, 200);
          assert.equal((await response.json()).ok, true);
        }
      },
    });
  });

  it("fails closed on missing, duplicate, malformed, oversized or mismatched CSRF cookies", async () => {
    await withCsrfServer({
      run: async ({ baseUrl }) => {
        const { cookie } = await getInitialToken(baseUrl);
        const validCookie = `${CSRF_COOKIE_NAME}=${cookie.token}`;
        const [nonce, mac] = cookie.token.split(".");
        const tamperedToken = `${nonce}.${mac.slice(0, -1)}${mac.endsWith("A") ? "B" : "A"}`;
        const cases = [
          { token: cookie.token, cookie: null },
          { token: null, cookie: validCookie },
          { token: cookie.token, cookie: `${validCookie}; ${validCookie}` },
          { token: cookie.token, cookie: `${CSRF_COOKIE_NAME}=short` },
          {
            token: cookie.token,
            cookie: `${CSRF_COOKIE_NAME}=${"x".repeat(4200)}`,
          },
          {
            token: tamperedToken,
            cookie: `${CSRF_COOKIE_NAME}=${tamperedToken}`,
          },
          {
            token: cookie.token,
            cookie: `${CSRF_COOKIE_NAME}=${cookie.token}!`,
          },
        ];
        for (const entry of cases) {
          const response = await fetch(`${baseUrl}/probe`, {
            method: "POST",
            headers: headersFor({ token: entry.token, cookie: entry.cookie }),
            body: "{}",
          });
          assert.equal(response.status, 403);
          assert.equal((await response.json()).error.code, "CSRF_INVALID");
          assert.equal(
            response.headers
              .getSetCookie()
              .some((value) => value.startsWith(`${CSRF_COOKIE_NAME}=`)),
            false,
          );
        }
      },
    });
  });

  it("rotates anonymous tokens and binds authenticated tokens to session ID", async () => {
    await withCsrfServer({
      session: verifiedSession,
      run: async ({ baseUrl }) => {
        const anon = await getInitialToken(baseUrl);
        const anonCookie = `${CSRF_COOKIE_NAME}=${anon.cookie.token}`;
        const anonPost = await fetch(`${baseUrl}/probe`, {
          method: "POST",
          headers: headersFor({ token: anon.cookie.token, cookie: anonCookie }),
          body: "{}",
        });
        assert.equal(anonPost.status, 200);
        assert.notEqual((await anonPost.json()).csrfToken, anon.cookie.token);

        const sessionCookie = `visco_session=valid-session-token`;
        const wrongBinding = await fetch(`${baseUrl}/probe`, {
          method: "POST",
          headers: headersFor({
            token: anon.cookie.token,
            cookie: `${anonCookie}; ${sessionCookie}`,
          }),
          body: "{}",
        });
        assert.equal(wrongBinding.status, 403);
        assert.equal((await wrongBinding.json()).error.code, "CSRF_INVALID");
        assert.equal(wrongBinding.headers.getSetCookie().length, 0);

        const bound = await getInitialToken(baseUrl, sessionCookie);
        assert.equal(bound.body.authenticated, true);
        assert.equal(bound.body.session.id, 42);
        const boundPost = await fetch(`${baseUrl}/probe`, {
          method: "POST",
          headers: headersFor({
            token: bound.cookie.token,
            cookie: `${CSRF_COOKIE_NAME}=${bound.cookie.token}; ${sessionCookie}`,
          }),
          body: "{}",
        });
        assert.equal(boundPost.status, 200);
        assert.notEqual((await boundPost.json()).csrfToken, bound.cookie.token);
      },
    });
  });

  it("coexists with G4 session clearing via appendHeader", async () => {
    await withCsrfServer({
      run: async ({ baseUrl }) => {
        const initial = await getInitialToken(baseUrl);
        const response = await fetch(`${baseUrl}/probe`, {
          method: "POST",
          headers: headersFor({
            token: initial.cookie.token,
            cookie: `${CSRF_COOKIE_NAME}=${initial.cookie.token}; visco_session=duplicate; visco_session=duplicate`,
          }),
          body: "{}",
        });
        assert.equal(response.status, 200);
        const cookies = response.headers.getSetCookie();
        assert.equal(cookies.length, 2);
        assert.equal(cookies[0].includes("visco_session=;"), true);
        assert.equal(cookies[0].includes("HttpOnly"), true);
        assert.equal(cookies[0].includes("Max-Age=0"), true);
        assert.equal(cookies[1].includes(`${CSRF_COOKIE_NAME}=`), true);
        assert.equal(cookies[1].includes("HttpOnly"), false);
        assert.equal(response.headers.get("cache-control"), "no-store");
      },
    });
  });
});
