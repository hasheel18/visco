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
      return 7;
    },
    async update({ id, categoryId, now: at }, activeConnection) {
      assert.equal(activeConnection, connection);
      const row = stores.equipment.find((item) => item.id === id);
      if (!row || row.archived_at !== null) return;
      if (categoryId !== undefined) row.category_id = categoryId;
      row.updated_at = at;
    },
    async archive({ id, now: at }, activeConnection) {
      assert.equal(activeConnection, connection);
      const row = stores.equipment.find((item) => item.id === id);
      if (!row || row.archived_at !== null) return false;
      row.archived_at = at;
      row.updated_at = at;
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
    async findByEquipment(equipmentId, activeConnection = null) {
      if (activeConnection) assert.equal(activeConnection, connection);
      return stores.specifications
        .filter((item) => item.equipment_id === equipmentId)
        .sort((a, b) => a.display_order - b.display_order || a.id - b.id)
        .map((row) => ({ ...row }));
    },
    async findForUpdateByEquipment(equipmentId, activeConnection) {
      assert.equal(activeConnection, connection);
      return stores.specifications
        .filter((item) => item.equipment_id === equipmentId)
        .sort((a, b) => a.id - b.id)
        .map((row) => ({ ...row }));
    },
    async countByEquipment(equipmentId, activeConnection = null) {
      if (activeConnection) assert.equal(activeConnection, connection);
      return stores.specifications.filter(
        (row) => row.equipment_id === equipmentId,
      ).length;
    },
    async customNameExists(
      { equipmentId, name, exceptId = null },
      activeConnection = null,
    ) {
      if (activeConnection) assert.equal(activeConnection, connection);
      return stores.specifications.some(
        (row) =>
          row.equipment_id === equipmentId &&
          row.template_id === null &&
          row.custom_name.toLowerCase() === name.toLowerCase() &&
          row.id !== exceptId,
      );
    },
    async insert(input, activeConnection) {
      assert.equal(activeConnection, connection);
      if (
        input.templateId !== null &&
        stores.specifications.some(
          (row) =>
            row.equipment_id === input.equipmentId &&
            row.template_id === input.templateId,
        )
      ) {
        const error = new Error("duplicate");
        error.code = "ER_DUP_ENTRY";
        throw error;
      }
      const id = stores.nextSpecificationId++;
      stores.specifications.push({
        id,
        equipment_id: input.equipmentId,
        template_id: input.templateId,
        value_type: input.valueType,
        value_text: input.valueType === "text" ? input.value : null,
        value_number: input.valueType === "number" ? input.value : null,
        value_boolean:
          input.valueType === "boolean" ? (input.value ? 1 : 0) : null,
        value_date: input.valueType === "date" ? input.value : null,
        custom_name: input.customName ?? null,
        custom_unit: input.customUnit ?? null,
        display_order: input.displayOrder,
        created_at: input.now,
        updated_at: input.now,
      });
      return id;
    },
    async update(input, activeConnection) {
      assert.equal(activeConnection, connection);
      const row = stores.specifications.find(
        (item) =>
          item.id === input.id && item.equipment_id === input.equipmentId,
      );
      if (!row) return false;
      Object.assign(row, {
        value_type: input.valueType,
        value_text: input.valueType === "text" ? input.value : null,
        value_number: input.valueType === "number" ? input.value : null,
        value_boolean:
          input.valueType === "boolean" ? (input.value ? 1 : 0) : null,
        value_date: input.valueType === "date" ? input.value : null,
        display_order: input.displayOrder,
        updated_at: input.now,
      });
      if (input.customName !== undefined) {
        row.custom_name = input.customName;
        row.custom_unit = input.customUnit ?? null;
      }
      return true;
    },
    async detach(input, activeConnection) {
      assert.equal(activeConnection, connection);
      const row = stores.specifications.find(
        (item) =>
          item.id === input.id &&
          item.equipment_id === input.equipmentId &&
          item.template_id === input.templateId,
      );
      if (!row) return false;
      row.custom_name = input.name;
      row.custom_unit = input.unit;
      row.template_id = null;
      row.updated_at = input.now;
      return true;
    },
    async remove({ id, equipmentId }, activeConnection) {
      assert.equal(activeConnection, connection);
      const index = stores.specifications.findIndex(
        (item) => item.id === id && item.equipment_id === equipmentId,
      );
      if (index === -1) return false;
      stores.specifications.splice(index, 1);
      return true;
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
    rawBody = null,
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
        : rawBody !== null
          ? rawBody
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
      {
        id: 2,
        parent_id: null,
        name: "Lighting",
        slug: "lighting",
        description: null,
        display_order: 1,
        archived_at: null,
        created_at: utc,
        updated_at: utc,
      },
    ],
    equipment: [
      {
        id: 7,
        category_id: 1,
        name: "Excavator",
        slug: "excavator",
        description: null,
        tracking_mode: "individual",
        pricing_mode: "inquiry_only",
        featured_order: null,
        archived_at: null,
        created_at: utc,
        updated_at: utc,
      },
    ],
    equipmentPricing: [],
    templates: [],
    specifications: [],
    nextTemplateId: 1,
    nextSpecificationId: 100,
  };
  const authStack = createAuthStack({
    env,
    repositories: createAuthRepositories(adminRow),
  });
  const catalogueRepositories = createCatalogueRepositories(stores);
  const catalogueStack = createCatalogueStack({
    env,
    repositories: catalogueRepositories,
    transaction: async (callback) => {
      const snapshot = JSON.stringify(stores.specifications);
      try {
        return await callback(catalogueRepositories.connection);
      } catch (error) {
        stores.specifications.splice(
          0,
          stores.specifications.length,
          ...JSON.parse(snapshot),
        );
        throw error;
      }
    },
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

  async function createTemplate(body, categoryId = 1) {
    const result = await call({
      method: "POST",
      path: `/api/v1/admin/categories/${categoryId}/specification-templates`,
      body,
    });
    assert.equal(result.status, 201, JSON.stringify(result.body));
    return result.body;
  }

  return {
    baseUrl,
    stores,
    catalogueRepositories,
    close,
    login,
    call,
    createTemplate,
  };
}

function specificationDtoKeys() {
  return [
    "createdAt",
    "displayOrder",
    "equipmentId",
    "id",
    "name",
    "templateId",
    "unit",
    "updatedAt",
    "value",
    "valueType",
  ];
}

describe("admin equipment specifications API", () => {
  it("enforces verified sessions, CSRF, Origin, Fetch Metadata, Content-Type and invalid JSON", async () => {
    const fixture = await createFixture();
    try {
      const unauthenticated = await request(fixture.baseUrl, {
        path: "/api/v1/admin/equipment/7/specifications",
      });
      assert.equal(unauthenticated.status, 401);
      assert.equal(unauthenticated.body.error.code, "UNAUTHORIZED");

      const badCsrf = await fixture.call({
        method: "PUT",
        path: "/api/v1/admin/equipment/7/specifications",
        body: { specifications: [] },
        token: "invalid",
      });
      assert.equal(badCsrf.status, 403);
      assert.equal(badCsrf.body.error.code, "CSRF_INVALID");

      const badOrigin = await fixture.call({
        method: "PUT",
        path: "/api/v1/admin/equipment/7/specifications",
        body: { specifications: [] },
        originHeader: "https://evil.example.test",
      });
      assert.equal(badOrigin.status, 403);
      assert.equal(badOrigin.body.error.code, "ORIGIN_INVALID");

      const badFetchSite = await fixture.call({
        path: "/api/v1/admin/equipment/7/specifications",
        secFetchSite: "cross-site",
      });
      assert.equal(badFetchSite.status, 403);
      assert.equal(badFetchSite.body.error.code, "FETCH_SITE_INVALID");

      const badContentType = await fixture.call({
        method: "PUT",
        path: "/api/v1/admin/equipment/7/specifications",
        body: { specifications: [] },
        contentType: "text/plain",
      });
      assert.equal(badContentType.status, 403);
      assert.equal(badContentType.body.error.code, "CONTENT_TYPE_INVALID");

      const nullBody = await fixture.call({
        method: "PUT",
        path: "/api/v1/admin/equipment/7/specifications",
        body: null,
      });
      assert.equal(nullBody.status, 400);
      assert.equal(nullBody.body.error.code, "INVALID_JSON");
      assert.equal(nullBody.headers.get("cache-control"), "no-store");

      const missing = await fixture.call({
        path: "/api/v1/admin/equipment/99/specifications",
      });
      assert.equal(missing.status, 404);
      assert.equal(missing.body.error.code, "NOT_FOUND");
      assert.equal(missing.headers.get("cache-control"), "no-store");
      assert.ok(missing.csrf);

      const health = await request(fixture.baseUrl);
      assert.equal(health.status, 200);
      assert.equal(health.body.status, "ok");
    } finally {
      await fixture.close();
    }
  });

  it("supports GET after PUT, all four typed values, deterministic ordering and second PUT replacement", async () => {
    const fixture = await createFixture();
    try {
      await fixture.createTemplate({
        name: "Power",
        valueType: "number",
        unit: "kW",
        required: true,
        displayOrder: 2,
      });
      await fixture.createTemplate({
        name: "Fuel",
        valueType: "text",
        displayOrder: 4,
      });
      await fixture.createTemplate({
        name: "Service Date",
        valueType: "date",
        displayOrder: 6,
      });

      const put = await fixture.call({
        method: "PUT",
        path: "/api/v1/admin/equipment/7/specifications",
        body: {
          specifications: [
            {
              name: "Zebra",
              valueType: "text",
              unit: " mm ",
              value: "  Tail  ",
            },
            { templateId: 3, value: "2024-02-29" },
            { templateId: 1, value: "-12.5" },
            { name: "Alpha", valueType: "boolean", value: false },
            { templateId: 2, value: "Diesel" },
          ],
        },
      });
      assert.equal(put.status, 200, JSON.stringify(put.body));
      assert.equal(put.headers.get("cache-control"), "no-store");
      assert.ok(put.csrf);
      assert.deepEqual(
        Object.keys(put.body.items[0]).sort(),
        specificationDtoKeys(),
      );
      assert.deepEqual(
        put.body.items.map((row) => [
          row.templateId,
          row.name,
          row.valueType,
          row.unit,
          row.value,
          row.displayOrder,
        ]),
        [
          [1, "Power", "number", "kW", "-12.500000", 2],
          [2, "Fuel", "text", null, "Diesel", 4],
          [3, "Service Date", "date", null, "2024-02-29", 6],
          [null, "Zebra", "text", "mm", "Tail", 7],
          [null, "Alpha", "boolean", null, false, 8],
        ],
      );
      const zebraId = put.body.items[3].id;
      const alphaId = put.body.items[4].id;

      const get = await fixture.call({
        path: "/api/v1/admin/equipment/7/specifications",
      });
      assert.equal(get.status, 200);
      assert.deepEqual(get.body, put.body);

      const second = await fixture.call({
        method: "PUT",
        path: "/api/v1/admin/equipment/7/specifications",
        body: {
          specifications: [
            { templateId: 1, value: "25.125" },
            { templateId: 2, value: "Petrol" },
            { templateId: 3, value: "2026-01-01" },
            { name: "zebra", valueType: "text", unit: "cm", value: "Updated" },
          ],
        },
      });
      assert.equal(second.status, 200, JSON.stringify(second.body));
      assert.equal(second.body.items.length, 4);
      assert.equal(second.body.items[0].value, "25.125000");
      assert.equal(second.body.items[3].id, zebraId);
      assert.equal(second.body.items[3].unit, "cm");
      assert.equal(second.body.items[3].value, "Updated");
      assert.equal(
        fixture.stores.specifications.some((row) => row.id === alphaId),
        false,
      );

      const getAfterSecond = await fixture.call({
        path: "/api/v1/admin/equipment/7/specifications",
      });
      assert.deepEqual(getAfterSecond.body, second.body);
    } finally {
      await fixture.close();
    }
  });

  it("enforces required templates, category ownership, typed values and custom-name rules", async () => {
    const fixture = await createFixture();
    try {
      await fixture.createTemplate({
        name: "Power",
        valueType: "number",
        required: true,
      });
      await fixture.createTemplate({
        name: "Fuel",
        valueType: "text",
      });
      const foreign = await fixture.createTemplate(
        { name: "Foreign", valueType: "boolean" },
        2,
      );

      const legacyGet = await fixture.call({
        path: "/api/v1/admin/equipment/7/specifications",
      });
      assert.equal(legacyGet.status, 200);
      assert.deepEqual(legacyGet.body.items, []);

      const put = (specifications) =>
        fixture.call({
          method: "PUT",
          path: "/api/v1/admin/equipment/7/specifications",
          body: { specifications },
        });

      const missingRequired = await put([]);
      assert.equal(missingRequired.status, 409);
      assert.equal(
        missingRequired.body.error.code,
        "REQUIRED_SPECIFICATION_MISSING",
      );

      const invalidTyped = await put([{ templateId: 1, value: 12.5 }]);
      assert.equal(invalidTyped.status, 400);
      assert.equal(invalidTyped.body.error.code, "VALIDATION_ERROR");

      const duplicateTemplate = await put([
        { templateId: 1, value: "1" },
        { templateId: 1, value: "2" },
      ]);
      assert.equal(duplicateTemplate.status, 400);
      assert.equal(duplicateTemplate.body.error.code, "VALIDATION_ERROR");

      const foreignTemplate = await put([
        { templateId: 1, value: "1" },
        { templateId: foreign.id, value: true },
      ]);
      assert.equal(foreignTemplate.status, 409);
      assert.equal(
        foreignTemplate.body.error.code,
        "SPECIFICATION_TEMPLATE_INVALID",
      );

      const templateNameCollision = await put([
        { templateId: 1, value: "1" },
        { name: "fuel", valueType: "text", value: "Clash" },
      ]);
      assert.equal(templateNameCollision.status, 409);
      assert.equal(
        templateNameCollision.body.error.code,
        "SPECIFICATION_TEMPLATE_NAME_CONFLICT",
      );

      const duplicateCustom = await put([
        { templateId: 1, value: "1" },
        { name: "Extra", valueType: "text", value: "A" },
        { name: "extra", valueType: "number", value: "2" },
      ]);
      assert.equal(duplicateCustom.status, 400);
      assert.equal(duplicateCustom.body.error.code, "VALIDATION_ERROR");

      assert.equal(fixture.stores.specifications.length, 0);
      const complete = await put([{ templateId: 1, value: "10" }]);
      assert.equal(complete.status, 200);

      const existingCustomConflict = await put([
        { templateId: 1, value: "10" },
        { name: "Custom", valueType: "text", value: "A" },
        { name: "CUSTOM", valueType: "text", value: "B" },
      ]);
      assert.equal(existingCustomConflict.status, 400);
      assert.equal(existingCustomConflict.body.error.code, "VALIDATION_ERROR");
    } finally {
      await fixture.close();
    }
  });

  it("supports explicit detachment with preserved values and labels and rejects conflicts", async () => {
    const fixture = await createFixture();
    try {
      const power = await fixture.createTemplate({
        name: "Power",
        valueType: "number",
        unit: "kW",
      });
      await fixture.createTemplate({
        name: "Fuel",
        valueType: "text",
      });
      const put = (specifications) =>
        fixture.call({
          method: "PUT",
          path: "/api/v1/admin/equipment/7/specifications",
          body: { specifications },
        });

      const seeded = await put([
        { templateId: power.id, value: "12500.5" },
        { name: "Note", valueType: "boolean", value: true },
      ]);
      assert.equal(seeded.status, 200);
      const powerRow = fixture.stores.specifications.find(
        (row) => row.template_id === power.id,
      );
      const noteRow = fixture.stores.specifications.find(
        (row) => row.custom_name === "Note",
      );

      const conflictingDetach = await put([
        { specificationId: powerRow.id, detach: true },
        { name: "power", valueType: "text", value: "Duplicate" },
      ]);
      assert.equal(conflictingDetach.status, 409);
      assert.equal(
        conflictingDetach.body.error.code,
        "SPECIFICATION_NAME_CONFLICT",
      );
      assert.equal(fixture.stores.specifications.length, 2);

      const badFields = await put([
        { specificationId: powerRow.id, detach: true, value: "Override" },
      ]);
      assert.equal(badFields.status, 400);
      assert.equal(badFields.body.error.code, "VALIDATION_ERROR");

      const customDetach = await put([
        { specificationId: noteRow.id, detach: true },
      ]);
      assert.equal(customDetach.status, 409);
      assert.equal(
        customDetach.body.error.code,
        "SPECIFICATION_DETACH_INVALID",
      );

      // Omission deletes Note; explicit detachment preserves Power as a custom row.
      const detached = await put([
        { specificationId: powerRow.id, detach: true },
      ]);
      assert.equal(detached.status, 200, JSON.stringify(detached.body));
      assert.equal(detached.body.items.length, 1);
      const row = detached.body.items[0];
      assert.deepEqual(Object.keys(row).sort(), specificationDtoKeys());
      assert.equal(row.id, powerRow.id);
      assert.equal(row.templateId, null);
      assert.equal(row.name, "Power");
      assert.equal(row.unit, "kW");
      assert.equal(row.valueType, "number");
      assert.equal(row.value, "12500.500000");
      assert.equal(row.displayOrder, powerRow.display_order);
      assert.equal(row.createdAt, new Date(powerRow.created_at).toISOString());
      assert.equal(fixture.stores.specifications.length, 1);
      assert.equal(fixture.stores.specifications[0].custom_name, "Power");
      assert.equal(fixture.stores.specifications[0].custom_unit, "kW");
    } finally {
      await fixture.close();
    }
  });

  it("protects archived equipment, blocks category changes with specifications and rolls back failed writes", async () => {
    const fixture = await createFixture();
    try {
      const changeCategory = (categoryId) =>
        fixture.call({
          method: "PATCH",
          path: "/api/v1/admin/equipment/7",
          body: { categoryId },
        });

      const allowedChange = await changeCategory(2);
      assert.equal(allowedChange.status, 200);
      assert.equal(allowedChange.body.categoryId, 2);
      const returned = await changeCategory(1);
      assert.equal(returned.status, 200);

      await fixture.createTemplate({
        name: "Power",
        valueType: "text",
      });
      const put = (specifications) =>
        fixture.call({
          method: "PUT",
          path: "/api/v1/admin/equipment/7/specifications",
          body: { specifications },
        });

      const created = await put([
        { name: "Custom", valueType: "date", value: "2026-06-15" },
      ]);
      assert.equal(created.status, 200);
      const blockedChange = await changeCategory(2);
      assert.equal(blockedChange.status, 409);
      assert.equal(
        blockedChange.body.error.code,
        "CATEGORY_CHANGE_WITH_SPECIFICATIONS",
      );
      assert.equal(fixture.stores.equipment[0].category_id, 1);
      assert.equal(fixture.stores.specifications.length, 1);

      const originalInsert =
        fixture.catalogueRepositories.equipmentSpecificationsRepository.insert;
      fixture.catalogueRepositories.equipmentSpecificationsRepository.insert =
        async () => {
          const error = new Error("injected SQL failure");
          error.code = "ER_LOCK_DEADLOCK";
          throw error;
        };
      const failed = await put([
        { name: "Another", valueType: "text", value: "Fail" },
      ]);
      assert.equal(failed.status, 500);
      assert.equal(failed.body.error.code, "INTERNAL_ERROR");
      assert.ok(failed.csrf);
      assert.equal(failed.headers.get("cache-control"), "no-store");
      assert.equal(fixture.stores.specifications.length, 1);
      fixture.catalogueRepositories.equipmentSpecificationsRepository.insert =
        originalInsert;

      const cleared = await put([]);
      assert.equal(cleared.status, 200);
      assert.deepEqual(cleared.body.items, []);
      const nowAllowed = await changeCategory(2);
      assert.equal(nowAllowed.status, 200);
      assert.equal(nowAllowed.body.categoryId, 2);

      const archived = await fixture.call({
        method: "POST",
        path: "/api/v1/admin/equipment/7/archive",
        body: {},
      });
      assert.equal(archived.status, 200);
      const archivedGet = await fixture.call({
        path: "/api/v1/admin/equipment/7/specifications",
      });
      assert.equal(archivedGet.status, 200);
      const archivedPut = await put([]);
      assert.equal(archivedPut.status, 409);
      assert.equal(archivedPut.body.error.code, "ARCHIVED_RECORD");
    } finally {
      await fixture.close();
    }
  });
});
