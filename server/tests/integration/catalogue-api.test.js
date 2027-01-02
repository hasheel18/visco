import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { createApp } from "../../src/app.js";
import { createAuthStack } from "../../src/config/auth.js";
import { createCatalogueStack } from "../../src/config/catalogue.js";
import { loadConfig } from "../../src/config/index.js";
import { hashPassword } from "../../src/security/password.js";
import {
  generateTotpCode,
  generateTotpSecret,
} from "../../src/security/totp.js";
import { encryptTotpSecret } from "../../src/security/totp-crypto.js";

const key = (byte) => Buffer.alloc(32, byte).toString("base64");
const origin = "http://127.0.0.1:5173";
const email = "owner@example.test";
const password = "test-test-test-test-15";
const csrfCookieName = "visco_csrf";
const sessionCookieName = "visco_session";

function syntheticEnv() {
  return {
    NODE_ENV: "test",
    AUTH_ENABLED: "true",
    DB_HOST: "192.0.2.1",
    DB_PORT: "1",
    DB_NAME: "visco_test",
    DB_USER: "synthetic_app_user",
    DB_PASSWORD: "synthetic-local-password",
    DB_CONNECT_TIMEOUT: "1",
    CHALLENGE_KEY: key(3),
    TOTP_ENCRYPTION_KEY: key(4),
    THROTTLE_KEY: key(5),
    PUBLIC_ORIGIN: origin,
    TRUST_PROXY: "false",
  };
}

function timestamp(value) {
  return value instanceof Date
    ? value
    : new Date(`${String(value).replace(" ", "T")}Z`);
}

function createAuthRepositories(adminRow) {
  const sessions = new Map();
  const attempts = new Map();
  let nextSessionId = 1;
  const active = (row, nowAt, cutoff) =>
    Boolean(row) &&
    row.revokedAt == null &&
    row.totpVerifiedAt != null &&
    timestamp(row.expiresAt) > timestamp(nowAt) &&
    timestamp(row.lastActivityAt) >= timestamp(cutoff);

  return {
    adminsRepository: {
      async findActiveByEmail(value) {
        return value === adminRow.email ? { ...adminRow } : null;
      },
      async findActiveById(id) {
        return id === adminRow.id ? { ...adminRow } : null;
      },
    },
    attemptsRepository: {
      async getSubjects({ subjects }) {
        return subjects
          .map((subject) =>
            attempts.get(`${subject.subjectType}:${subject.subjectHash}`),
          )
          .filter(Boolean)
          .map((row) => ({ ...row }));
      },
      async recordFailures({ subjects, at }) {
        return {
          subjects: subjects.map((subject) => ({
            ...subject,
            failedCount: 1,
            windowStartedAt: at,
            lockedUntil: null,
          })),
          locked: false,
          retryAfterSeconds: 0,
        };
      },
      async resetOnSuccess() {
        return 0;
      },
    },
    sessionRepository: {
      async createPending({ adminId, tokenHash, expiresAt, lastActivityAt }) {
        const id = nextSessionId++;
        sessions.set(tokenHash, {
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
        const row = sessions.get(tokenHash);
        return row ? { ...row } : null;
      },
      async findActiveSessionByHash({ tokenHash, nowAt, inactivityCutoff }) {
        const row = sessions.get(tokenHash);
        return active(row, nowAt, inactivityCutoff) ? { ...row } : null;
      },
      async touchActivity({ id, tokenHash, at, nowAt, inactivityCutoff }) {
        const row = sessions.get(tokenHash);
        if (!row || row.id !== id || !active(row, nowAt, inactivityCutoff)) {
          return false;
        }
        row.lastActivityAt = new Date(
          Math.max(
            timestamp(row.lastActivityAt).getTime(),
            timestamp(at).getTime(),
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
        const row = sessions.get(challengeHash);
        if (
          !row ||
          row.adminId !== adminId ||
          row.totpVerifiedAt != null ||
          row.revokedAt != null ||
          timestamp(row.expiresAt) <= timestamp(nowAt)
        ) {
          return false;
        }
        sessions.delete(challengeHash);
        row.tokenHash = sessionHash;
        row.totpVerifiedAt = totpVerifiedAt;
        row.lastActivityAt = lastActivityAt;
        row.expiresAt = expiresAt;
        sessions.set(sessionHash, row);
        return true;
      },
      async rotate({ id, oldHash, newHash, at, nowAt }) {
        const row = sessions.get(oldHash);
        const cutoff = new Date(timestamp(nowAt).getTime() - 30 * 60 * 1000);
        if (!row || row.id !== id || !active(row, nowAt, cutoff)) {
          return false;
        }
        sessions.delete(oldHash);
        row.tokenHash = newHash;
        row.lastActivityAt = at;
        sessions.set(newHash, row);
        return true;
      },
      async revoke({ id, at }) {
        for (const row of sessions.values()) {
          if (row.id === id && row.revokedAt == null) {
            row.revokedAt = at;
            return true;
          }
        }
        return false;
      },
      async revokeInactiveByTokenHash() {
        return false;
      },
    },
  };
}

/** In-memory mirror of the categories/equipment SQL guards. */
function createCatalogueRepositories(stores) {
  const connection = { stores };
  const matches = (
    row,
    { includeArchived = false, categoryId = null, q = null },
  ) => {
    if (!includeArchived && row.archived_at !== null) return false;
    if (categoryId !== null && row.category_id !== categoryId) return false;
    if (q !== null) {
      const needle = q.toLowerCase();
      if (
        !row.name.toLowerCase().includes(needle) &&
        !row.slug.toLowerCase().includes(needle) &&
        !(row.description ?? "").toLowerCase().includes(needle)
      ) {
        return false;
      }
    }
    return true;
  };

  const categoriesRepository = {
    async findById(id) {
      const row = stores.categories.find((item) => item.id === id);
      return row ? { ...row } : null;
    },
    async findForUpdate(id, activeConnection) {
      assert.equal(activeConnection, connection);
      return this.findById(id);
    },
    async findMany({ includeArchived = false, parentId = undefined } = {}) {
      return stores.categories
        .filter(
          (row) =>
            (includeArchived || row.archived_at === null) &&
            (parentId === null
              ? row.parent_id === null
              : parentId === undefined || row.parent_id === parentId),
        )
        .sort((a, b) => a.display_order - b.display_order || a.id - b.id)
        .map((row) => ({ ...row }));
    },
    async listActiveIds(parentId) {
      return (await this.findMany({ includeArchived: false, parentId })).map(
        (row) => row.id,
      );
    },
    async slugExists(slug, { exceptId = null } = {}) {
      return stores.categories.some(
        (row) => row.slug === slug && row.id !== exceptId,
      );
    },
    async countActiveChildren(parentId) {
      return stores.categories.filter(
        (row) => row.parent_id === parentId && row.archived_at === null,
      ).length;
    },
    async countActiveEquipment(categoryId) {
      return stores.equipment.filter(
        (row) => row.category_id === categoryId && row.archived_at === null,
      ).length;
    },
    async countActiveTemplates(categoryId) {
      return stores.specificationTemplates.filter(
        (row) => row.category_id === categoryId,
      ).length;
    },
    async insert(input) {
      const id = stores.nextCategoryId++;
      stores.categories.push({
        id,
        parent_id: input.parentId,
        name: input.name,
        slug: input.slug,
        description: input.description,
        display_order: input.displayOrder,
        archived_at: null,
        created_at: input.now,
        updated_at: input.now,
      });
      return id;
    },
    async update({ id, ...patch }) {
      const row = stores.categories.find((item) => item.id === id);
      Object.assign(row, {
        parent_id: patch.parentId ?? row.parent_id,
        name: patch.name ?? row.name,
        slug: patch.slug ?? row.slug,
        description: patch.description ?? row.description,
        display_order: patch.displayOrder ?? row.display_order,
        updated_at: patch.now,
      });
    },
    async setDisplayOrder({ id, displayOrder, now }) {
      const row = stores.categories.find((item) => item.id === id);
      row.display_order = displayOrder;
      row.updated_at = now;
    },
    async archive({ id, now }) {
      const row = stores.categories.find((item) => item.id === id);
      if (row.archived_at !== null) return false;
      row.archived_at = now;
      row.updated_at = now;
      return true;
    },
  };

  const equipmentRepository = {
    async findById(id) {
      const row = stores.equipment.find((item) => item.id === id);
      return row ? { ...row } : null;
    },
    async findForUpdate(id, activeConnection) {
      assert.equal(activeConnection, connection);
      return this.findById(id);
    },
    async findPublicBySlug(slug) {
      const row = stores.equipment.find(
        (item) => item.slug === slug && item.archived_at === null,
      );
      return row ? { ...row } : null;
    },
    async findPage(filters) {
      const rows = stores.equipment
        .filter((row) => matches(row, filters))
        .sort((a, b) => b.id - a.id);
      const total = rows.length;
      const start = (filters.page - 1) * filters.pageSize;
      return {
        items: rows
          .slice(start, start + filters.pageSize)
          .map((row) => ({ ...row })),
        total,
      };
    },
    async slugExists(slug, { exceptId = null } = {}) {
      return stores.equipment.some(
        (row) => row.slug === slug && row.id !== exceptId,
      );
    },
    async insert(input) {
      const id = stores.nextEquipmentId++;
      stores.equipment.push({
        id,
        category_id: input.categoryId,
        name: input.name,
        slug: input.slug,
        description: input.description,
        tracking_mode: input.trackingMode,
        pricing_mode: input.pricingMode,
        featured_order: null,
        archived_at: null,
        created_at: input.now,
        updated_at: input.now,
      });
      return id;
    },
    async update({ id, ...patch }) {
      const row = stores.equipment.find((item) => item.id === id);
      Object.assign(row, {
        category_id: patch.categoryId ?? row.category_id,
        name: patch.name ?? row.name,
        slug: patch.slug ?? row.slug,
        description: patch.description ?? row.description,
        tracking_mode: patch.trackingMode ?? row.tracking_mode,
        pricing_mode: patch.pricingMode ?? row.pricing_mode,
        updated_at: patch.now,
      });
    },
    async archive({ id, now }) {
      const row = stores.equipment.find((item) => item.id === id);
      if (row.archived_at !== null) return false;
      row.archived_at = now;
      row.updated_at = now;
      return true;
    },
  };

  const equipmentPricingRepository = {
    async findByEquipment(equipmentId) {
      return stores.equipmentPricing
        .filter((row) => row.equipment_id === equipmentId)
        .sort(
          (a, b) =>
            ["hourly", "daily", "weekly", "monthly"].indexOf(a.period) -
              ["hourly", "daily", "weekly", "monthly"].indexOf(b.period) ||
            a.id - b.id,
        )
        .map((row) => ({ ...row }));
    },
    async findForUpdateByEquipment(equipmentId, activeConnection) {
      assert.equal(activeConnection, connection);
      const rows = stores.equipmentPricing
        .filter((row) => row.equipment_id === equipmentId)
        .sort((a, b) => a.id - b.id);
      return rows.map((row) => ({ ...row }));
    },
    async activateOrUpdate({ id, amount, active = 1, now: at }) {
      const row = stores.equipmentPricing.find((item) => item.id === id);
      if (!row) return false;
      row.amount = amount;
      row.active = active;
      row.updated_at = at;
      return true;
    },
    async deactivate({ id, now: at }) {
      const row = stores.equipmentPricing.find((item) => item.id === id);
      if (!row || row.active !== 1) return false;
      row.active = 0;
      row.updated_at = at;
      return true;
    },
    async deactivateAll({ equipmentId, now: at }) {
      let affected = 0;
      for (const row of stores.equipmentPricing) {
        if (row.equipment_id === equipmentId && row.active === 1) {
          row.active = 0;
          row.updated_at = at;
          affected += 1;
        }
      }
      return affected;
    },
    async insert({ equipmentId, period, amount, now: at }) {
      const id = stores.equipmentPricing.length + 1;
      stores.equipmentPricing.push({
        id,
        equipment_id: equipmentId,
        period,
        amount,
        active: 1,
        created_at: at,
        updated_at: at,
      });
      return id;
    },
  };

  const equipmentSpecificationsRepository = {
    async countByEquipment(equipmentId, activeConnection) {
      assert.equal(activeConnection, connection);
      return stores.specifications.filter(
        (row) => row.equipment_id === equipmentId,
      ).length;
    },
  };

  return {
    categoriesRepository,
    equipmentRepository,
    equipmentPricingRepository,
    equipmentSpecificationsRepository,
    connection,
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

function cookieValue(cookies, name) {
  const match = [...cookies]
    .reverse()
    .find(
      (value) =>
        value.startsWith(`${name}=`) &&
        value.slice(name.length + 1).trim() !== "",
    );
  return match ? match.split(";")[0] : null;
}

async function request(baseUrl, options = {}) {
  const {
    method = "GET",
    path = "/api/health",
    body,
    cookies = [],
    token = null,
    originHeader = origin,
    secFetchSite = "same-origin",
    contentType = "application/json",
  } = options;
  const headers = {};
  if (originHeader !== null) headers.origin = originHeader;
  if (secFetchSite !== null) headers["sec-fetch-site"] = secFetchSite;
  if (method !== "GET" && contentType !== null)
    headers["content-type"] = contentType;
  if (token) headers["x-csrf-token"] = token;
  if (cookies.length > 0) headers.cookie = cookies.join("; ");
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body:
      method === "GET"
        ? undefined
        : body === undefined
          ? "{}"
          : JSON.stringify(body),
  });
  return {
    status: response.status,
    body: await response.json(),
    cookies: response.headers.getSetCookie(),
    csrf: csrfFrom(response),
  };
}

async function createFixture() {
  const env = syntheticEnv();
  const totpSecret = generateTotpSecret();
  const adminRow = {
    id: 1,
    email,
    display_name: "Owner",
    password_hash: await hashPassword(password),
    totp_secret_encrypted: encryptTotpSecret(
      Buffer.from(totpSecret),
      Buffer.from(env.TOTP_ENCRYPTION_KEY, "base64"),
    ),
    totp_enrolled_at: new Date(),
    is_active: 1,
  };
  const stores = {
    categories: [],
    equipment: [],
    equipmentPricing: [],
    specificationTemplates: [],
    specifications: [],
    nextCategoryId: 1,
    nextEquipmentId: 1,
  };
  const authStack = createAuthStack({
    env,
    repositories: createAuthRepositories(adminRow),
  });
  const catalogueRepositories = createCatalogueRepositories(stores);
  const catalogueStack = createCatalogueStack({
    env,
    repositories: catalogueRepositories,
    transaction: (callback) => callback(catalogueRepositories.connection),
    csrf: authStack.csrf,
  });
  const app = createApp({
    config: loadConfig({ NODE_ENV: "test", JSON_BODY_LIMIT: "100kb" }),
    security: authStack.security,
    session: authStack.sessionMiddleware,
    csrf: authStack.csrfMiddleware,
    authRouter: authStack.authRouter,
    adminRouter: catalogueStack.router,
  });
  const server = await new Promise((resolve, reject) => {
    const instance = app.listen(0, "127.0.0.1", () => resolve(instance));
    instance.once("error", reject);
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  async function close() {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }

  async function login() {
    let result = await request(baseUrl, { path: "/api/v1/auth/session" });
    assert.equal(result.status, 200);
    const csrfCookie = result.csrf.header;
    const csrfToken = result.csrf.token;

    result = await request(baseUrl, {
      method: "POST",
      path: "/api/v1/auth/login",
      body: { email, password },
      cookies: [csrfCookie],
      token: csrfToken,
    });
    assert.equal(result.status, 200, JSON.stringify(result.body));
    const challenge = result.body.challenge;
    const anonCsrf = result.csrf;

    result = await request(baseUrl, {
      method: "POST",
      path: "/api/v1/auth/totp-verify",
      body: { challenge, code: await generateTotpCode(totpSecret) },
      cookies: [anonCsrf.header],
      token: anonCsrf.token,
    });
    assert.equal(result.status, 200, JSON.stringify(result.body));
    assert.equal(
      cookieValue(result.cookies, csrfCookieName),
      `visco_csrf=${result.csrf.token}`,
    );
    return {
      cookies: [
        cookieValue(result.cookies, sessionCookieName),
        `visco_csrf=${result.csrf.token}`,
      ],
      token: result.csrf.token,
    };
  }

  return {
    app,
    baseUrl,
    stores,
    authStack,
    catalogueRepositories,
    close,
    login,
  };
}

async function createCaller(fixture) {
  const auth = await fixture.login();
  const state = {
    sessionCookie: auth.cookies.find((value) =>
      value.startsWith(`${sessionCookieName}=`),
    ),
    csrfCookie: auth.cookies.find((value) =>
      value.startsWith(`${csrfCookieName}=`),
    ),
    token: auth.token,
  };

  async function call(options = {}) {
    const result = await request(fixture.baseUrl, {
      ...options,
      cookies: [state.sessionCookie, state.csrfCookie],
      token: options.token ?? state.token,
    });
    const rotated = result.cookies.find((value) =>
      value.startsWith(`${csrfCookieName}=`),
    );
    if (rotated) {
      state.csrfCookie = rotated.split(";")[0];
      state.token = result.csrf?.token ?? state.token;
    }
    return result;
  }

  return { call, state };
}

describe("admin catalogue API (G1)", () => {
  it("requires verified session, CSRF, exact origin, fetch metadata and JSON", async () => {
    const fixture = await createFixture();
    try {
      const unauthenticated = await request(fixture.baseUrl, {
        path: "/api/v1/admin/categories",
      });
      assert.equal(unauthenticated.status, 401);
      assert.equal(unauthenticated.body.error.code, "UNAUTHORIZED");

      const auth = await fixture.login();
      const authenticated = await request(fixture.baseUrl, {
        path: "/api/v1/admin/categories",
        cookies: auth.cookies,
      });
      assert.equal(
        authenticated.status,
        200,
        JSON.stringify(authenticated.body),
      );

      const badCsrf = await request(fixture.baseUrl, {
        method: "POST",
        path: "/api/v1/admin/categories",
        body: { name: "Lights" },
        cookies: auth.cookies,
        token: "invalid-token-value-0000",
      });
      assert.equal(badCsrf.status, 403);
      assert.equal(badCsrf.body.error.code, "CSRF_INVALID");

      const badOrigin = await request(fixture.baseUrl, {
        method: "POST",
        path: "/api/v1/admin/categories",
        body: { name: "Lights" },
        cookies: auth.cookies,
        token: auth.token,
        originHeader: "https://evil.example",
      });
      assert.equal(badOrigin.status, 403);
      assert.equal(badOrigin.body.error.code, "ORIGIN_INVALID");

      const badFetchSite = await request(fixture.baseUrl, {
        method: "POST",
        path: "/api/v1/admin/categories",
        body: { name: "Lights" },
        cookies: auth.cookies,
        token: auth.token,
        secFetchSite: "cross-site",
      });
      assert.equal(badFetchSite.status, 403);
      assert.equal(badFetchSite.body.error.code, "FETCH_SITE_INVALID");

      const badContentType = await request(fixture.baseUrl, {
        method: "POST",
        path: "/api/v1/admin/categories",
        body: { name: "Lights" },
        cookies: auth.cookies,
        token: auth.token,
        contentType: "text/plain",
      });
      assert.equal(badContentType.status, 403);
      assert.equal(badContentType.body.error.code, "CONTENT_TYPE_INVALID");

      const health = await request(fixture.baseUrl);
      assert.equal(health.status, 200);
      const unknownDenied = await request(fixture.baseUrl, {
        path: "/api/v1/admin/unknown",
      });
      assert.equal(unknownDenied.status, 401);
      assert.equal(unknownDenied.body.error.code, "UNAUTHORIZED");
      const unknown = await request(fixture.baseUrl, {
        path: "/api/v1/admin/unknown",
        cookies: auth.cookies,
      });
      assert.equal(unknown.status, 404);
      assert.equal(unknown.body.error.code, "NOT_FOUND");
    } finally {
      await fixture.close();
    }
  });

  it("manages categories, ordering, hierarchy and archive guards", async () => {
    const fixture = await createFixture();
    try {
      const { call, state } = await createCaller(fixture);
      const initialToken = state.token;

      const first = await call({
        method: "POST",
        path: "/api/v1/admin/categories",
        body: { name: "Lighting" },
      });
      assert.equal(first.status, 201, JSON.stringify(first.body));
      assert.equal(first.body.slug, "lighting");
      assert.equal(first.body.parentId, null);
      assert.equal(first.body.archivedAt, null);
      assert.ok(first.csrf && first.csrf.token !== initialToken);

      const second = await call({
        method: "POST",
        path: "/api/v1/admin/categories",
        body: { name: "Audio", slug: "audio", displayOrder: 1 },
      });
      assert.equal(second.status, 201);

      const child = await call({
        method: "POST",
        path: "/api/v1/admin/categories",
        body: { name: "LED Lights", parentId: first.body.id },
      });
      assert.equal(child.status, 201);
      assert.equal(child.body.parentId, first.body.id);

      const grandchild = await call({
        method: "POST",
        path: "/api/v1/admin/categories",
        body: { name: "Deep", slug: "deep", parentId: child.body.id },
      });
      assert.equal(grandchild.status, 400);
      assert.equal(grandchild.body.error.code, "HIERARCHY_DEPTH_EXCEEDED");

      const cycle = await call({
        method: "PATCH",
        path: `/api/v1/admin/categories/${first.body.id}`,
        body: { parentId: first.body.id },
      });
      assert.equal(cycle.status, 400);
      assert.equal(cycle.body.error.code, "CATEGORY_CYCLE");

      const duplicate = await call({
        method: "POST",
        path: "/api/v1/admin/categories",
        body: { name: "Duplicate", slug: "LIGHTING" },
      });
      assert.equal(duplicate.status, 409);
      assert.equal(duplicate.body.error.code, "SLUG_CONFLICT");

      const reordered = await call({
        method: "PUT",
        path: "/api/v1/admin/categories/order",
        body: { orderedIds: [second.body.id, first.body.id] },
      });
      assert.equal(reordered.status, 200);
      assert.deepEqual(
        reordered.body.items.map((item) => item.id),
        [second.body.id, first.body.id],
      );
      assert.deepEqual(
        reordered.body.items.map((item) => item.displayOrder),
        [0, 1],
      );

      const badOrder = await call({
        method: "PUT",
        path: "/api/v1/admin/categories/order",
        body: { orderedIds: [first.body.id] },
      });
      assert.equal(badOrder.status, 409);
      assert.equal(badOrder.body.error.code, "ORDER_CONFLICT");

      const explicitTopLevelOrder = await call({
        method: "PUT",
        path: "/api/v1/admin/categories/order",
        body: { parentId: null, orderedIds: [first.body.id, second.body.id] },
      });
      assert.equal(explicitTopLevelOrder.status, 200);
      assert.deepEqual(
        explicitTopLevelOrder.body.items.map((item) => item.id),
        [first.body.id, second.body.id],
      );

      const nullBodyArchive = await call({
        method: "POST",
        path: `/api/v1/admin/categories/${child.body.id}/archive`,
        body: null,
      });
      assert.equal(nullBodyArchive.status, 400);
      assert.equal(nullBodyArchive.body.error.code, "INVALID_JSON");

      const invalidBodyArchive = await call({
        method: "POST",
        path: `/api/v1/admin/categories/${child.body.id}/archive`,
        body: { reason: "obsolete" },
      });
      assert.equal(invalidBodyArchive.status, 400);
      assert.equal(invalidBodyArchive.body.error.code, "VALIDATION_ERROR");

      const parentArchive = await call({
        method: "POST",
        path: `/api/v1/admin/categories/${first.body.id}/archive`,
        body: {},
      });
      assert.equal(parentArchive.status, 409);
      assert.equal(
        parentArchive.body.error.code,
        "CATEGORY_HAS_ACTIVE_CHILDREN",
      );

      const patched = await call({
        method: "PATCH",
        path: `/api/v1/admin/categories/${child.body.id}`,
        body: { description: "Child category" },
      });
      assert.equal(patched.status, 200);
      assert.equal(patched.body.description, "Child category");
    } finally {
      await fixture.close();
    }
  });

  it("manages equipment, references, modes, listing, archive and slug reservation", async () => {
    const fixture = await createFixture();
    try {
      const { call } = await createCaller(fixture);

      const category = await call({
        method: "POST",
        path: "/api/v1/admin/categories",
        body: { name: "Lighting" },
      });
      const categoryId = category.body.id;

      const created = await call({
        method: "POST",
        path: "/api/v1/admin/equipment",
        body: {
          categoryId,
          name: "Spot Light",
          trackingMode: "individual",
          pricingMode: "rates",
          rates: [{ period: "hourly", amount: "1500.00" }],
        },
      });
      assert.equal(created.status, 201, JSON.stringify(created.body));
      assert.equal(created.body.slug, "spot-light");
      assert.equal(created.body.trackingMode, "individual");
      assert.equal(created.body.pricingMode, "rates");
      assert.equal(fixture.stores.equipmentPricing.length, 1);
      assert.equal(fixture.stores.equipmentPricing[0].active, 1);

      const missingRates = await call({
        method: "POST",
        path: "/api/v1/admin/equipment",
        body: {
          categoryId,
          name: "No Rates",
          trackingMode: "individual",
          pricingMode: "rates",
        },
      });
      assert.equal(missingRates.status, 400);
      assert.equal(missingRates.body.error.code, "VALIDATION_ERROR");

      const inquiryWithRates = await call({
        method: "POST",
        path: "/api/v1/admin/equipment",
        body: {
          categoryId,
          name: "Inquiry With Rates",
          trackingMode: "individual",
          pricingMode: "inquiry_only",
          rates: [{ period: "hourly", amount: "1500.00" }],
        },
      });
      assert.equal(inquiryWithRates.status, 400);
      assert.equal(inquiryWithRates.body.error.code, "VALIDATION_ERROR");

      const invalidMode = await call({
        method: "POST",
        path: "/api/v1/admin/equipment",
        body: {
          categoryId,
          name: "Bad",
          trackingMode: "serial",
          pricingMode: "rates",
        },
      });
      assert.equal(invalidMode.status, 400);
      assert.equal(invalidMode.body.error.code, "VALIDATION_ERROR");

      const missingCategory = await call({
        method: "POST",
        path: "/api/v1/admin/equipment",
        body: {
          categoryId: 999,
          name: "Orphan",
          trackingMode: "bulk",
          pricingMode: "inquiry_only",
        },
      });
      assert.equal(missingCategory.status, 404);
      assert.equal(missingCategory.body.error.code, "CATEGORY_NOT_FOUND");

      const list = await call({
        path: `/api/v1/admin/equipment?categoryId=${categoryId}&q=spot&page=1&pageSize=10`,
      });
      assert.equal(list.status, 200);
      assert.equal(list.body.total, 1);
      assert.equal(list.body.items[0].id, created.body.id);

      const patched = await call({
        method: "PATCH",
        path: `/api/v1/admin/equipment/${created.body.id}`,
        body: { trackingMode: "bulk", pricingMode: "inquiry_only" },
      });
      assert.equal(patched.status, 200);
      assert.equal(patched.body.trackingMode, "bulk");
      assert.equal(patched.body.pricingMode, "inquiry_only");
      assert.equal(fixture.stores.equipmentPricing[0].active, 0);

      const invalidTransition = await call({
        method: "PATCH",
        path: `/api/v1/admin/equipment/${created.body.id}`,
        body: { pricingMode: "rates" },
      });
      assert.equal(invalidTransition.status, 409);
      assert.equal(
        invalidTransition.body.error.code,
        "PRICING_TRANSITION_INVALID",
      );

      const inUse = await call({
        method: "POST",
        path: `/api/v1/admin/categories/${categoryId}/archive`,
        body: {},
      });
      assert.equal(inUse.status, 409);
      assert.equal(inUse.body.error.code, "CATEGORY_IN_USE");

      const nullBodyEquipmentArchive = await call({
        method: "POST",
        path: `/api/v1/admin/equipment/${created.body.id}/archive`,
        body: null,
      });
      assert.equal(nullBodyEquipmentArchive.status, 400);
      assert.equal(nullBodyEquipmentArchive.body.error.code, "INVALID_JSON");

      const archived = await call({
        method: "POST",
        path: `/api/v1/admin/equipment/${created.body.id}/archive`,
        body: {},
      });
      assert.equal(archived.status, 200);
      assert.notEqual(archived.body.archivedAt, null);
      assert.equal(
        await fixture.catalogueRepositories.equipmentRepository.findPublicBySlug(
          "spot-light",
        ),
        null,
      );

      const archivedList = await call({ path: "/api/v1/admin/equipment" });
      assert.equal(archivedList.body.total, 0);
      const includeArchived = await call({
        path: "/api/v1/admin/equipment?includeArchived=true",
      });
      assert.equal(includeArchived.body.total, 1);

      const archivedMutation = await call({
        method: "PATCH",
        path: `/api/v1/admin/equipment/${created.body.id}`,
        body: { name: "Changed" },
      });
      assert.equal(archivedMutation.status, 409);
      assert.equal(archivedMutation.body.error.code, "ARCHIVED_RECORD");

      const slugReuse = await call({
        method: "POST",
        path: "/api/v1/admin/equipment",
        body: {
          categoryId,
          name: "Another Spot",
          slug: "spot-light",
          trackingMode: "bulk",
          pricingMode: "rates",
          rates: [{ period: "daily", amount: "7500.00" }],
        },
      });
      assert.equal(slugReuse.status, 409);
      assert.equal(slugReuse.body.error.code, "SLUG_CONFLICT");

      fixture.stores.specificationTemplates.push({
        id: 1,
        category_id: categoryId,
        name: "Operating Weight",
        value_type: "number",
        unit: "kg",
        required: 0,
        display_order: 0,
      });
      const categoryWithTemplates = await call({
        method: "POST",
        path: `/api/v1/admin/categories/${categoryId}/archive`,
        body: {},
      });
      assert.equal(categoryWithTemplates.status, 409);
      assert.equal(
        categoryWithTemplates.body.error.code,
        "CATEGORY_HAS_TEMPLATES",
      );
      fixture.stores.specificationTemplates.length = 0;

      const categoryArchived = await call({
        method: "POST",
        path: `/api/v1/admin/categories/${categoryId}/archive`,
        body: {},
      });
      assert.equal(categoryArchived.status, 200);

      const archivedCategoryRef = await call({
        method: "POST",
        path: "/api/v1/admin/equipment",
        body: {
          categoryId,
          name: "New Spot",
          slug: "new-spot",
          trackingMode: "bulk",
          pricingMode: "rates",
          rates: [{ period: "hourly", amount: "1500.00" }],
        },
      });
      assert.equal(archivedCategoryRef.status, 409);
      assert.equal(archivedCategoryRef.body.error.code, "CATEGORY_ARCHIVED");

      const archivedCategoryMutation = await call({
        method: "PATCH",
        path: `/api/v1/admin/categories/${categoryId}`,
        body: { name: "Changed" },
      });
      assert.equal(archivedCategoryMutation.status, 409);
      assert.equal(archivedCategoryMutation.body.error.code, "ARCHIVED_RECORD");

      const archivedSlugReuse = await call({
        method: "POST",
        path: "/api/v1/admin/categories",
        body: { name: "Reuse", slug: "lighting" },
      });
      assert.equal(archivedSlugReuse.status, 409);
      assert.equal(archivedSlugReuse.body.error.code, "SLUG_CONFLICT");

      assert.match(
        archived.body.archivedAt,
        /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/,
      );
    } finally {
      await fixture.close();
    }
  });
});
