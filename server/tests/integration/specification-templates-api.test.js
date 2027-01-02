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
const utc = "2026-12-27 10:20:30.123";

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
      async getSubjects() {
        return [];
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

function createCatalogueRepositories(stores) {
  const connection = { stores };
  const categoriesRepository = {
    async findById(id) {
      const row = stores.categories.find((item) => item.id === id);
      return row ? { ...row } : null;
    },
    async findForUpdate(id, activeConnection) {
      assert.equal(activeConnection, connection);
      return this.findById(id);
    },
    async countActiveChildren() {
      return 0;
    },
    async countActiveEquipment() {
      return 0;
    },
    async countActiveTemplates(categoryId, activeConnection) {
      assert.equal(activeConnection, connection);
      return stores.templates.filter((row) => row.category_id === categoryId)
        .length;
    },
    async update({ id, now: at }) {
      const row = stores.categories.find((item) => item.id === id);
      row.updated_at = at;
    },
    async archive({ id, now: at }) {
      const row = stores.categories.find((item) => item.id === id);
      if (row.archived_at !== null) return false;
      row.archived_at = at;
      row.updated_at = at;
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
    async slugExists() {
      return false;
    },
    async insert() {
      return 1;
    },
    async update() {},
    async archive() {
      return true;
    },
  };
  const equipmentPricingRepository = {
    async findByEquipment() {
      return [];
    },
    async findForUpdateByEquipment() {
      return [];
    },
    async deactivateAll() {
      return 0;
    },
    async insert() {
      return 1;
    },
  };
  const specificationTemplatesRepository = {
    async findById(id) {
      const row = stores.templates.find((item) => item.id === id);
      return row ? { ...row } : null;
    },
    async findForUpdate(id, activeConnection) {
      assert.equal(activeConnection, connection);
      return this.findById(id);
    },
    async findByCategory(categoryId, activeConnection = null) {
      if (activeConnection) assert.equal(activeConnection, connection);
      return stores.templates
        .filter((row) => row.category_id === categoryId)
        .sort((a, b) => a.display_order - b.display_order || a.id - b.id)
        .map((row) => ({ ...row }));
    },
    async findForUpdateByCategory(categoryId, activeConnection) {
      assert.equal(activeConnection, connection);
      return stores.templates
        .filter((row) => row.category_id === categoryId)
        .sort((a, b) => a.id - b.id)
        .map((row) => ({ ...row }));
    },
    async nameExists(categoryId, name, { exceptId = null } = {}) {
      const target = name.toLowerCase();
      return stores.templates.some(
        (row) =>
          row.category_id === categoryId &&
          row.name.toLowerCase() === target &&
          row.id !== exceptId,
      );
    },
    async maxDisplayOrder(categoryId) {
      const rows = stores.templates.filter(
        (row) => row.category_id === categoryId,
      );
      return rows.length === 0
        ? -1
        : Math.max(...rows.map((row) => row.display_order));
    },
    async countByCategory(categoryId) {
      return stores.templates.filter((row) => row.category_id === categoryId)
        .length;
    },
    async countByTemplate(templateId) {
      return stores.specifications.filter(
        (row) => row.template_id === templateId,
      ).length;
    },
    async findSpecificationsForUpdateByTemplate(templateId, activeConnection) {
      assert.equal(activeConnection, connection);
      return stores.specifications
        .filter((row) => row.template_id === templateId)
        .sort((a, b) => a.id - b.id)
        .map((row) => ({ ...row }));
    },
    async detachSpecificationsByTemplate(
      { templateId, name, unit, now: at },
      activeConnection,
    ) {
      assert.equal(activeConnection, connection);
      let affected = 0;
      for (const row of stores.specifications) {
        if (row.template_id === templateId) {
          row.custom_name = name;
          row.custom_unit = unit;
          row.template_id = null;
          row.updated_at = at;
          affected += 1;
        }
      }
      return affected;
    },
    async insert(input, activeConnection) {
      assert.equal(activeConnection, connection);
      if (
        stores.templates.some(
          (row) =>
            row.category_id === input.categoryId &&
            row.name.toLowerCase() === input.name.toLowerCase(),
        )
      ) {
        const error = new Error("duplicate");
        error.code = "ER_DUP_ENTRY";
        throw error;
      }
      const id = stores.nextTemplateId++;
      stores.templates.push({
        id,
        category_id: input.categoryId,
        name: input.name,
        value_type: input.valueType,
        unit: input.unit ?? null,
        required: input.required ? 1 : 0,
        display_order: input.displayOrder,
        created_at: input.now,
        updated_at: input.now,
      });
      return id;
    },
    async update({ id, categoryId, ...patch }, activeConnection) {
      assert.equal(activeConnection, connection);
      const row = stores.templates.find(
        (item) => item.id === id && item.category_id === categoryId,
      );
      if (!row) return false;
      Object.assign(row, {
        name: patch.name ?? row.name,
        value_type: patch.valueType ?? row.value_type,
        unit: patch.unit !== undefined ? patch.unit : row.unit,
        required:
          patch.required !== undefined
            ? patch.required
              ? 1
              : 0
            : row.required,
        display_order: patch.displayOrder ?? row.display_order,
        updated_at: patch.now,
      });
      return true;
    },
    async setDisplayOrder(
      { id, categoryId, displayOrder, now: at },
      activeConnection,
    ) {
      assert.equal(activeConnection, connection);
      const row = stores.templates.find(
        (item) => item.id === id && item.category_id === categoryId,
      );
      if (!row) return false;
      row.display_order = displayOrder;
      row.updated_at = at;
      return true;
    },
    async remove({ id, categoryId }, activeConnection) {
      assert.equal(activeConnection, connection);
      const index = stores.templates.findIndex(
        (item) => item.id === id && item.category_id === categoryId,
      );
      if (index === -1) return false;
      stores.templates.splice(index, 1);
      return true;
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
    specificationTemplatesRepository,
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
    headers: response.headers,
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
    categories: [
      {
        id: 1,
        parent_id: null,
        name: "Excavators",
        slug: "excavators",
        description: null,
        display_order: 0,
        archived_at: null,
        created_at: utc,
        updated_at: utc,
      },
    ],
    equipment: [{ id: 7, archived_at: null, category_id: 1 }],
    equipmentPricing: [],
    templates: [],
    specifications: [],
    nextTemplateId: 1,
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
    result = await request(baseUrl, {
      method: "POST",
      path: "/api/v1/auth/login",
      body: { email, password },
      cookies: [result.csrf.header],
      token: result.csrf.token,
    });
    assert.equal(result.status, 200, JSON.stringify(result.body));
    const anonCsrf = result.csrf;
    result = await request(baseUrl, {
      method: "POST",
      path: "/api/v1/auth/totp-verify",
      body: {
        challenge: result.body.challenge,
        code: await generateTotpCode(totpSecret),
      },
      cookies: [anonCsrf.header],
      token: anonCsrf.token,
    });
    assert.equal(result.status, 200, JSON.stringify(result.body));
    return {
      cookies: [
        cookieValue(result.cookies, sessionCookieName),
        `visco_csrf=${result.csrf.token}`,
      ],
      token: result.csrf.token,
    };
  }

  async function call(options = {}) {
    const auth = await login();
    return request(baseUrl, {
      ...options,
      cookies: auth.cookies,
      token: options.token === undefined ? auth.token : options.token,
    });
  }

  return { baseUrl, stores, close, login, call };
}

function templateDtoKeys() {
  return [
    "categoryId",
    "createdAt",
    "displayOrder",
    "id",
    "name",
    "required",
    "unit",
    "updatedAt",
    "valueType",
  ];
}

describe("admin specification templates API", () => {
  it("enforces verified sessions, CSRF, Origin, Fetch Metadata and Content-Type", async () => {
    const fixture = await createFixture();
    try {
      const unauthenticated = await request(fixture.baseUrl, {
        path: "/api/v1/admin/categories/1/specification-templates",
      });
      assert.equal(unauthenticated.status, 401);
      assert.equal(unauthenticated.body.error.code, "UNAUTHORIZED");

      const badCsrf = await fixture.call({
        method: "POST",
        path: "/api/v1/admin/categories/1/specification-templates",
        body: { name: "Power", valueType: "number" },
        token: "invalid",
      });
      assert.equal(badCsrf.status, 403);
      assert.equal(badCsrf.body.error.code, "CSRF_INVALID");

      const badOrigin = await fixture.call({
        method: "POST",
        path: "/api/v1/admin/categories/1/specification-templates",
        body: { name: "Power", valueType: "number" },
        originHeader: "https://evil.example.test",
      });
      assert.equal(badOrigin.status, 403);
      assert.equal(badOrigin.body.error.code, "ORIGIN_INVALID");

      const badFetchSite = await fixture.call({
        method: "GET",
        path: "/api/v1/admin/categories/1/specification-templates",
        secFetchSite: "cross-site",
      });
      assert.equal(badFetchSite.status, 403);
      assert.equal(badFetchSite.body.error.code, "FETCH_SITE_INVALID");

      const badContentType = await fixture.call({
        method: "POST",
        path: "/api/v1/admin/categories/1/specification-templates",
        body: { name: "Power", valueType: "number" },
        contentType: "text/plain",
      });
      assert.equal(badContentType.status, 403);
      assert.equal(badContentType.body.error.code, "CONTENT_TYPE_INVALID");

      const missing = await fixture.call({
        path: "/api/v1/admin/categories/999/specification-templates",
      });
      assert.equal(missing.status, 404);
      assert.equal(missing.body.error.code, "CATEGORY_NOT_FOUND");
      assert.equal(missing.headers.get("cache-control"), "no-store");
      assert.ok(missing.csrf);

      const health = await request(fixture.baseUrl);
      assert.equal(health.status, 200);
      assert.equal(health.body.status, "ok");
    } finally {
      await fixture.close();
    }
  });

  it("supports CRUD, append-on-create ordering, validation and safe DTOs", async () => {
    const fixture = await createFixture();
    try {
      const invalidType = await fixture.call({
        method: "POST",
        path: "/api/v1/admin/categories/1/specification-templates",
        body: { name: "Power", valueType: "integer" },
      });
      assert.equal(invalidType.status, 400);
      assert.equal(invalidType.body.error.code, "VALIDATION_ERROR");

      const invalidUnit = await fixture.call({
        method: "POST",
        path: "/api/v1/admin/categories/1/specification-templates",
        body: { name: "Power", valueType: "number", unit: "   " },
      });
      assert.equal(invalidUnit.status, 400);
      assert.equal(invalidUnit.body.error.code, "VALIDATION_ERROR");

      const created = await fixture.call({
        method: "POST",
        path: "/api/v1/admin/categories/1/specification-templates",
        body: {
          name: " Operating Weight ",
          valueType: "number",
          unit: " kg ",
        },
      });
      assert.equal(created.status, 201, JSON.stringify(created.body));
      assert.deepEqual(Object.keys(created.body).sort(), templateDtoKeys());
      assert.equal(created.body.name, "Operating Weight");
      assert.equal(created.body.unit, "kg");
      assert.equal(created.body.required, false);
      assert.equal(created.body.displayOrder, 0);

      const duplicate = await fixture.call({
        method: "POST",
        path: "/api/v1/admin/categories/1/specification-templates",
        body: { name: "operating weight", valueType: "text" },
      });
      assert.equal(duplicate.status, 409);
      assert.equal(duplicate.body.error.code, "TEMPLATE_NAME_CONFLICT");

      const second = await fixture.call({
        method: "POST",
        path: "/api/v1/admin/categories/1/specification-templates",
        body: { name: "Fuel Type", valueType: "text", displayOrder: 9 },
      });
      assert.equal(second.status, 201);
      assert.equal(second.body.displayOrder, 9);

      const third = await fixture.call({
        method: "POST",
        path: "/api/v1/admin/categories/1/specification-templates",
        body: { name: "Hydraulic Pressure", valueType: "boolean" },
      });
      assert.equal(third.status, 201);
      assert.equal(third.body.displayOrder, 10);

      const list = await fixture.call({
        path: "/api/v1/admin/categories/1/specification-templates",
      });
      assert.equal(list.status, 200);
      assert.deepEqual(
        list.body.items.map((row) => row.name),
        ["Operating Weight", "Fuel Type", "Hydraulic Pressure"],
      );

      const fetched = await fixture.call({
        path: `/api/v1/admin/specification-templates/${created.body.id}`,
      });
      assert.equal(fetched.status, 200);
      assert.equal(fetched.body.id, created.body.id);

      const emptyPatch = await fixture.call({
        method: "PATCH",
        path: `/api/v1/admin/specification-templates/${created.body.id}`,
        body: {},
      });
      assert.equal(emptyPatch.status, 400);
      assert.equal(emptyPatch.body.error.code, "VALIDATION_ERROR");

      const patched = await fixture.call({
        method: "PATCH",
        path: `/api/v1/admin/specification-templates/${created.body.id}`,
        body: { required: true, unit: null },
      });
      assert.equal(patched.status, 200);
      assert.equal(patched.body.required, true);
      assert.equal(patched.body.unit, null);
    } finally {
      await fixture.close();
    }
  });

  it("enforces category-local rules, reorder, archive guard and detachment on delete", async () => {
    const fixture = await createFixture();
    try {
      const created = await fixture.call({
        method: "POST",
        path: "/api/v1/admin/categories/1/specification-templates",
        body: {
          name: "Operating Weight",
          valueType: "number",
          unit: "kg",
        },
      });
      const templateId = created.body.id;
      const second = await fixture.call({
        method: "POST",
        path: "/api/v1/admin/categories/1/specification-templates",
        body: { name: "Fuel Type", valueType: "text" },
      });
      const third = await fixture.call({
        method: "POST",
        path: "/api/v1/admin/categories/1/specification-templates",
        body: { name: "Service Interval", valueType: "date" },
      });

      fixture.stores.specifications.push(
        {
          id: 20,
          equipment_id: 7,
          template_id: templateId,
          value_type: "number",
          value_text: null,
          value_number: "12500.000000",
          value_boolean: null,
          value_date: null,
          custom_name: null,
          custom_unit: null,
          display_order: 3,
          created_at: utc,
          updated_at: utc,
        },
        {
          id: 21,
          equipment_id: 7,
          template_id: templateId,
          value_type: "number",
          value_text: null,
          value_number: "9000.000000",
          value_boolean: null,
          value_date: null,
          custom_name: null,
          custom_unit: null,
          display_order: 4,
          created_at: utc,
          updated_at: utc,
        },
      );

      const typeChange = await fixture.call({
        method: "PATCH",
        path: `/api/v1/admin/specification-templates/${templateId}`,
        body: { valueType: "text" },
      });
      assert.equal(typeChange.status, 409);
      assert.equal(typeChange.body.error.code, "TEMPLATE_HAS_VALUES");

      const badOrder = await fixture.call({
        method: "PUT",
        path: "/api/v1/admin/categories/1/specification-templates/order",
        body: { orderedIds: [third.body.id, templateId] },
      });
      assert.equal(badOrder.status, 409);
      assert.equal(badOrder.body.error.code, "ORDER_CONFLICT");

      const reordered = await fixture.call({
        method: "PUT",
        path: "/api/v1/admin/categories/1/specification-templates/order",
        body: {
          orderedIds: [third.body.id, templateId, second.body.id],
        },
      });
      assert.equal(reordered.status, 200);
      assert.deepEqual(
        reordered.body.items.map((row) => [row.id, row.displayOrder]),
        [
          [third.body.id, 0],
          [templateId, 1],
          [second.body.id, 2],
        ],
      );

      const archiveBlocked = await fixture.call({
        method: "POST",
        path: "/api/v1/admin/categories/1/archive",
        body: {},
      });
      assert.equal(archiveBlocked.status, 409);
      assert.equal(archiveBlocked.body.error.code, "CATEGORY_HAS_TEMPLATES");

      const deleted = await fixture.call({
        method: "DELETE",
        path: `/api/v1/admin/specification-templates/${templateId}`,
        body: {},
      });
      assert.equal(deleted.status, 200, JSON.stringify(deleted.body));
      assert.equal(deleted.body.detached, 2);
      assert.equal(deleted.body.template.name, "Operating Weight");
      assert.equal(deleted.body.template.unit, "kg");
      assert.equal(fixture.stores.templates.length, 2);
      assert.deepEqual(
        fixture.stores.specifications.map((row) => [
          row.id,
          row.template_id,
          row.custom_name,
          row.custom_unit,
          row.value_type,
          row.value_number,
          row.display_order,
        ]),
        [
          [20, null, "Operating Weight", "kg", "number", "12500.000000", 3],
          [21, null, "Operating Weight", "kg", "number", "9000.000000", 4],
        ],
      );

      const nullBodyDelete = await fixture.call({
        method: "DELETE",
        path: `/api/v1/admin/specification-templates/${second.body.id}`,
        body: null,
      });
      assert.equal(nullBodyDelete.status, 400);
      assert.equal(nullBodyDelete.body.error.code, "INVALID_JSON");

      const remaining = await fixture.call({
        method: "POST",
        path: "/api/v1/admin/categories/1/archive",
        body: {},
      });
      assert.equal(remaining.status, 409);
      assert.equal(remaining.body.error.code, "CATEGORY_HAS_TEMPLATES");

      for (const id of [second.body.id, third.body.id]) {
        const result = await fixture.call({
          method: "DELETE",
          path: `/api/v1/admin/specification-templates/${id}`,
          body: {},
        });
        assert.equal(result.status, 200);
      }

      const archiveAllowed = await fixture.call({
        method: "POST",
        path: "/api/v1/admin/categories/1/archive",
        body: {},
      });
      assert.equal(archiveAllowed.status, 200);

      const archivedRead = await fixture.call({
        path: "/api/v1/admin/categories/1/specification-templates",
      });
      assert.equal(archivedRead.status, 200);
      assert.deepEqual(archivedRead.body.items, []);

      const archivedMutation = await fixture.call({
        method: "POST",
        path: "/api/v1/admin/categories/1/specification-templates",
        body: { name: "After Archive", valueType: "text" },
      });
      assert.equal(archivedMutation.status, 409);
      assert.equal(archivedMutation.body.error.code, "CATEGORY_ARCHIVED");
    } finally {
      await fixture.close();
    }
  });
});
