import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { createApp } from "../../src/app.js";
import { createAuthStack } from "../../src/config/auth.js";
import { createCatalogueStack } from "../../src/config/catalogue.js";
import { loadConfig } from "../../src/config/index.js";
import { MediaProviderError } from "../../src/integrations/cloudinary-media.js";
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

function createCatalogueRepositories(stores, providerState) {
  const connection = { stores };
  const categoriesRepository = {
    async findById(id) {
      return stores.categories.find((row) => row.id === id) ?? null;
    },
    async findForUpdate(id, activeConnection) {
      assert.equal(activeConnection, connection);
      return categoriesRepository.findById(id);
    },
    async countActiveChildren() {
      return 0;
    },
    async countActiveEquipment() {
      return 0;
    },
    async countActiveTemplates(categoryId) {
      return stores.templates.filter((row) => row.category_id === categoryId)
        .length;
    },
    async update() {},
    async archive({ id, now: at }) {
      const row = stores.categories.find((item) => item.id === id);
      if (!row || row.archived_at !== null) return false;
      row.archived_at = at;
      row.updated_at = at;
      return true;
    },
  };
  const equipmentRepository = {
    async findById(id) {
      return stores.equipment.find((row) => row.id === id) ?? null;
    },
    async findForUpdate(id, activeConnection) {
      assert.equal(activeConnection, connection);
      return equipmentRepository.findById(id);
    },
    async findFeatured(activeConnection = null) {
      if (activeConnection) assert.equal(activeConnection, connection);
      return stores.equipment
        .filter(
          (row) => row.archived_at === null && row.featured_order !== null,
        )
        .sort((a, b) => a.featured_order - b.featured_order || a.id - b.id)
        .map((row) => ({ ...row }));
    },
    async findActiveForUpdate(activeConnection) {
      assert.equal(activeConnection, connection);
      return stores.equipment
        .filter((row) => row.archived_at === null)
        .sort((a, b) => a.id - b.id)
        .map((row) => ({ ...row }));
    },
    async updateFeaturedOrder(
      { id, featuredOrder, now: at },
      activeConnection,
    ) {
      assert.equal(activeConnection, connection);
      const row = stores.equipment.find((item) => item.id === id);
      if (!row || row.archived_at !== null) return false;
      row.featured_order = featuredOrder;
      row.updated_at = at;
      return true;
    },
    async slugExists(slug, { exceptId = null } = {}) {
      return stores.equipment.some(
        (row) => row.slug === slug && row.id !== exceptId,
      );
    },
    async insert(input, activeConnection) {
      assert.equal(activeConnection, connection);
      const id = stores.nextEquipmentId++;
      stores.equipment.push({
        id,
        category_id: input.categoryId,
        name: input.name,
        slug: input.slug,
        description: input.description ?? null,
        tracking_mode: input.trackingMode,
        pricing_mode: input.pricingMode,
        featured_order: null,
        archived_at: null,
        created_at: input.now,
        updated_at: input.now,
      });
      return id;
    },
    async update({ id, now: at, ...patch }, activeConnection) {
      assert.equal(activeConnection, connection);
      const row = stores.equipment.find((item) => item.id === id);
      if (!row || row.archived_at !== null) return;
      if (patch.categoryId !== undefined) row.category_id = patch.categoryId;
      row.updated_at = at;
    },
    async archive({ id, now: at }, activeConnection) {
      assert.equal(activeConnection, connection);
      const row = stores.equipment.find((item) => item.id === id);
      if (!row || row.archived_at !== null) return false;
      row.archived_at = at;
      row.featured_order = null;
      row.updated_at = at;
      return true;
    },
  };
  const equipmentPricingRepository = {
    async findByEquipment(equipmentId) {
      return stores.pricing.filter((row) => row.equipment_id === equipmentId);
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
      return stores.templates.find((row) => row.id === id) ?? null;
    },
    async findForUpdate(id, activeConnection) {
      assert.equal(activeConnection, connection);
      return specificationTemplatesRepository.findById(id);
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
    async nameExists(categoryId, name) {
      return stores.templates.some(
        (row) =>
          row.category_id === categoryId &&
          row.name.toLowerCase() === name.toLowerCase(),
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
  };
  const equipmentSpecificationsRepository = {
    async findByEquipment(equipmentId, activeConnection = null) {
      if (activeConnection) assert.equal(activeConnection, connection);
      return stores.specifications
        .filter((row) => row.equipment_id === equipmentId)
        .sort((a, b) => a.display_order - b.display_order || a.id - b.id)
        .map((row) => ({ ...row }));
    },
    async findForUpdateByEquipment(equipmentId, activeConnection) {
      assert.equal(activeConnection, connection);
      return stores.specifications
        .filter((row) => row.equipment_id === equipmentId)
        .sort((a, b) => a.id - b.id)
        .map((row) => ({ ...row }));
    },
    async countByEquipment(equipmentId, activeConnection = null) {
      if (activeConnection) assert.equal(activeConnection, connection);
      return stores.specifications.filter(
        (row) => row.equipment_id === equipmentId,
      ).length;
    },
    async customNameExists({ equipmentId, name, exceptId = null }) {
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
      return true;
    },
    async detach() {
      return false;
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
  const equipmentImagesRepository = {
    async findByEquipment(equipmentId, activeConnection = null) {
      if (activeConnection) assert.equal(activeConnection, connection);
      return stores.images
        .filter((row) => row.equipment_id === equipmentId)
        .sort((a, b) => a.display_order - b.display_order || a.id - b.id)
        .map((row) => ({ ...row }));
    },
    async findForUpdateByEquipment(equipmentId, activeConnection) {
      assert.equal(activeConnection, connection);
      return stores.images
        .filter((row) => row.equipment_id === equipmentId)
        .sort((a, b) => a.id - b.id)
        .map((row) => ({ ...row }));
    },
    async insert(input, activeConnection) {
      assert.equal(activeConnection, connection);
      if (stores.failImageInsert) {
        throw new Error("injected SQL failure");
      }
      const id = stores.nextImageId++;
      stores.images.push({
        id,
        equipment_id: input.equipmentId,
        public_url: input.publicUrl,
        provider_public_id: input.providerPublicId,
        display_order: input.displayOrder,
        created_at: input.now,
        updated_at: input.now,
      });
      return id;
    },
    async updateOrders({ equipmentId, orders, now: at }, activeConnection) {
      assert.equal(activeConnection, connection);
      for (const { id, displayOrder } of orders) {
        const row = stores.images.find(
          (item) => item.id === id && item.equipment_id === equipmentId,
        );
        if (!row) return false;
        row.display_order = displayOrder;
        row.updated_at = at;
      }
      return true;
    },
    async remove({ id, equipmentId }, activeConnection) {
      assert.equal(activeConnection, connection);
      const index = stores.images.findIndex(
        (item) => item.id === id && item.equipment_id === equipmentId,
      );
      if (index === -1) return false;
      stores.images.splice(index, 1);
      return true;
    },
  };
  const mediaProvider = {
    async upload({ bytes, contentType }) {
      providerState.calls.push({
        op: "upload",
        contentType,
        size: bytes.length,
      });
      if (providerState.failUpload) {
        throw new MediaProviderError("Synthetic provider failure.");
      }
      const name = `asset-${providerState.calls.length}`;
      return {
        publicUrl: `https://res.cloudinary.com/demo/image/upload/${name}.img`,
        providerPublicId: `visco/equipment/${name}`,
      };
    },
    async destroy({ providerPublicId }) {
      providerState.calls.push({ op: "destroy", providerPublicId });
      if (providerState.failDestroy) {
        throw new Error("Synthetic destroy failure.");
      }
    },
  };

  return {
    categoriesRepository,
    equipmentRepository,
    equipmentPricingRepository,
    specificationTemplatesRepository,
    equipmentSpecificationsRepository,
    equipmentImagesRepository,
    mediaProvider,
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

function pngBase64() {
  return Buffer.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x41,
  ]).toString("base64");
}

function jpegBase64() {
  return Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x42]).toString("base64");
}

function webpBase64() {
  const bytes = Buffer.alloc(16, 0x42);
  bytes.write("RIFF", 0, "ascii");
  bytes.write("WEBP", 8, "ascii");
  return bytes.toString("base64");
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
      {
        id: 9,
        category_id: 2,
        name: "Tower Light",
        slug: "tower-light",
        description: null,
        tracking_mode: "bulk",
        pricing_mode: "inquiry_only",
        featured_order: null,
        archived_at: null,
        created_at: utc,
        updated_at: utc,
      },
    ],
    pricing: [],
    templates: [],
    specifications: [],
    images: [],
    nextEquipmentId: 20,
    nextTemplateId: 1,
    nextSpecificationId: 100,
    nextImageId: 200,
  };
  const providerState = { calls: [], failUpload: false, failDestroy: false };
  const authStack = createAuthStack({
    env,
    repositories: createAuthRepositories(adminRow),
  });
  const catalogueRepositories = createCatalogueRepositories(
    stores,
    providerState,
  );
  const catalogueStack = createCatalogueStack({
    env,
    repositories: catalogueRepositories,
    mediaProvider: catalogueRepositories.mediaProvider,
    transaction: async (callback) => {
      const snapshotImages = structuredClone(stores.images);
      const snapshotEquipment = structuredClone(stores.equipment);
      try {
        return await callback(catalogueRepositories.connection);
      } catch (error) {
        stores.images.splice(0, stores.images.length, ...snapshotImages);
        stores.equipment.splice(
          0,
          stores.equipment.length,
          ...snapshotEquipment,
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

  return { baseUrl, stores, providerState, close, login, call };
}

function imageDtoKeys() {
  return ["createdAt", "displayOrder", "equipmentId", "id", "updatedAt", "url"];
}

describe("admin equipment media and featured API", () => {
  it("enforces verified sessions, CSRF, Origin, Fetch Metadata, Content-Type, no-store and safe DTOs", async () => {
    const fixture = await createFixture();
    try {
      const unauthenticated = await request(fixture.baseUrl, {
        path: "/api/v1/admin/equipment/7/images",
      });
      assert.equal(unauthenticated.status, 401);
      assert.equal(unauthenticated.body.error.code, "UNAUTHORIZED");

      const badCsrf = await fixture.call({
        method: "POST",
        path: "/api/v1/admin/equipment/7/images",
        token: "invalid.token",
        body: {
          fileName: "a.png",
          contentType: "image/png",
          dataBase64: pngBase64(),
        },
      });
      assert.equal(badCsrf.status, 403);
      assert.equal(badCsrf.body.error.code, "CSRF_INVALID");

      const badOrigin = await fixture.call({
        method: "POST",
        path: "/api/v1/admin/equipment/7/images",
        originHeader: "https://evil.example.test",
        body: {
          fileName: "a.png",
          contentType: "image/png",
          dataBase64: pngBase64(),
        },
      });
      assert.equal(badOrigin.status, 403);
      assert.equal(badOrigin.body.error.code, "ORIGIN_INVALID");

      const badFetchSite = await fixture.call({
        method: "POST",
        path: "/api/v1/admin/equipment/7/images",
        secFetchSite: "cross-site",
        body: {
          fileName: "a.png",
          contentType: "image/png",
          dataBase64: pngBase64(),
        },
      });
      assert.equal(badFetchSite.status, 403);
      assert.equal(badFetchSite.body.error.code, "FETCH_SITE_INVALID");

      const badContentType = await fixture.call({
        method: "POST",
        path: "/api/v1/admin/equipment/7/images",
        contentType: "multipart/form-data",
        rawBody: "raw",
      });
      assert.equal(badContentType.status, 403);
      assert.equal(badContentType.body.error.code, "CONTENT_TYPE_INVALID");

      const nullBody = await fixture.call({
        method: "POST",
        path: "/api/v1/admin/equipment/7/images",
        rawBody: "null",
      });
      assert.equal(nullBody.status, 400);
      assert.equal(nullBody.body.error.code, "INVALID_JSON");
      assert.equal(nullBody.headers.get("cache-control"), "no-store");
      assert.equal(fixture.providerState.calls.length, 0);
    } finally {
      await fixture.close();
    }
  });

  it("supports the complete upload, ordering, primary-image and delete lifecycle", async () => {
    const fixture = await createFixture();
    try {
      const first = await fixture.call({
        method: "POST",
        path: "/api/v1/admin/equipment/7/images",
        body: {
          fileName: "front.png",
          contentType: "image/png",
          dataBase64: pngBase64(),
        },
      });
      assert.equal(first.status, 201, JSON.stringify(first.body));
      assert.deepEqual(Object.keys(first.body).sort(), imageDtoKeys());
      assert.equal(first.body.displayOrder, 0);
      assert.equal(first.body.equipmentId, 7);
      assert.match(first.body.url, /^https:\/\/res\.cloudinary\.com\//);
      assert.equal(first.headers.get("cache-control"), "no-store");
      assert.ok(first.csrf);

      const second = await fixture.call({
        method: "POST",
        path: "/api/v1/admin/equipment/7/images",
        body: {
          fileName: "side.jpg",
          contentType: "image/jpeg",
          dataBase64: jpegBase64(),
        },
      });
      assert.equal(second.status, 201);
      assert.equal(second.body.displayOrder, 1);

      const third = await fixture.call({
        method: "POST",
        path: "/api/v1/admin/equipment/7/images",
        body: {
          fileName: "detail.webp",
          contentType: "image/webp",
          dataBase64: webpBase64(),
        },
      });
      assert.equal(third.status, 201);
      assert.equal(third.body.displayOrder, 2);

      const initial = await fixture.call({
        path: "/api/v1/admin/equipment/7/images",
      });
      assert.equal(initial.status, 200);
      assert.deepEqual(
        initial.body.items.map((item) => item.id),
        [first.body.id, second.body.id, third.body.id],
      );
      // Primary image is the first item in deterministic display order.
      assert.equal(initial.body.items[0].url, first.body.url);

      const reorder = await fixture.call({
        method: "PUT",
        path: "/api/v1/admin/equipment/7/images/order",
        body: { orderedIds: [third.body.id, first.body.id, second.body.id] },
      });
      assert.equal(reorder.status, 200);
      assert.deepEqual(
        reorder.body.items.map((item) => [item.id, item.displayOrder]),
        [
          [third.body.id, 0],
          [first.body.id, 1],
          [second.body.id, 2],
        ],
      );

      const badOrder = await fixture.call({
        method: "PUT",
        path: "/api/v1/admin/equipment/7/images/order",
        body: { orderedIds: [third.body.id] },
      });
      assert.equal(badOrder.status, 409);
      assert.equal(badOrder.body.error.code, "ORDER_CONFLICT");

      const removed = await fixture.call({
        method: "DELETE",
        path: `/api/v1/admin/equipment/7/images/${third.body.id}`,
        body: {},
      });
      assert.equal(removed.status, 200, JSON.stringify(removed.body));
      assert.equal(removed.body.deleted.id, third.body.id);
      assert.equal(removed.body.deleted.url, third.body.url);
      assert.ok(
        fixture.providerState.calls.some((entry) => entry.op === "destroy"),
      );

      const remaining = await fixture.call({
        path: "/api/v1/admin/equipment/7/images",
      });
      assert.deepEqual(
        remaining.body.items.map((item) => item.id),
        [first.body.id, second.body.id],
      );
      assert.equal(remaining.body.items[0].displayOrder, 1);
      assert.equal(remaining.body.items[1].displayOrder, 2);
    } finally {
      await fixture.close();
    }
  });

  it("rejects invalid uploads and provider failures with compensating cleanup", async () => {
    const fixture = await createFixture();
    try {
      const mismatch = await fixture.call({
        method: "POST",
        path: "/api/v1/admin/equipment/7/images",
        body: {
          fileName: "a.png",
          contentType: "image/png",
          dataBase64: jpegBase64(),
        },
      });
      assert.equal(mismatch.status, 400);
      assert.equal(mismatch.body.error.code, "VALIDATION_ERROR");

      const badName = await fixture.call({
        method: "POST",
        path: "/api/v1/admin/equipment/7/images",
        body: {
          fileName: "../a.png",
          contentType: "image/png",
          dataBase64: pngBase64(),
        },
      });
      assert.equal(badName.status, 400);
      assert.equal(badName.body.error.code, "VALIDATION_ERROR");

      const oversizedBytes = Buffer.alloc(10 * 1024 * 1024 + 1, 0x41);
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(
        oversizedBytes,
        0,
      );
      const oversized = await fixture.call({
        method: "POST",
        path: "/api/v1/admin/equipment/7/images",
        body: {
          fileName: "large.png",
          contentType: "image/png",
          dataBase64: oversizedBytes.toString("base64"),
        },
      });
      assert.equal(oversized.status, 400);
      assert.equal(oversized.body.error.code, "VALIDATION_ERROR");

      fixture.providerState.failUpload = true;
      const providerFailure = await fixture.call({
        method: "POST",
        path: "/api/v1/admin/equipment/7/images",
        body: {
          fileName: "a.png",
          contentType: "image/png",
          dataBase64: pngBase64(),
        },
      });
      assert.equal(providerFailure.status, 502);
      assert.equal(providerFailure.body.error.code, "MEDIA_PROVIDER_ERROR");
      assert.equal(fixture.stores.images.length, 0);

      fixture.providerState.failUpload = false;
      fixture.stores.failImageInsert = true;
      const dbFailure = await fixture.call({
        method: "POST",
        path: "/api/v1/admin/equipment/7/images",
        body: {
          fileName: "a.png",
          contentType: "image/png",
          dataBase64: pngBase64(),
        },
      });
      assert.equal(dbFailure.status, 500);
      assert.equal(dbFailure.body.error.code, "INTERNAL_ERROR");
      assert.equal(fixture.stores.images.length, 0);
      assert.equal(
        fixture.providerState.calls.filter((entry) => entry.op === "destroy")
          .length,
        1,
      );
      fixture.stores.failImageInsert = false;
    } finally {
      await fixture.close();
    }
  });

  it("manages featured ordering, archive behavior and cross-feature regressions", async () => {
    const fixture = await createFixture();
    try {
      const emptyFeatured = await fixture.call({
        path: "/api/v1/admin/equipment/featured",
      });
      assert.equal(emptyFeatured.status, 200);
      assert.deepEqual(emptyFeatured.body.items, []);

      const ordered = await fixture.call({
        method: "PUT",
        path: "/api/v1/admin/equipment/featured/order",
        body: { orderedIds: [9, 7] },
      });
      assert.equal(ordered.status, 200, JSON.stringify(ordered.body));
      assert.deepEqual(
        ordered.body.items.map((item) => [item.id, item.featuredOrder]),
        [
          [9, 0],
          [7, 1],
        ],
      );

      const listed = await fixture.call({
        path: "/api/v1/admin/equipment/featured",
      });
      assert.equal(listed.status, 200);
      assert.deepEqual(
        listed.body.items.map((item) => item.id),
        [9, 7],
      );

      const stale = await fixture.call({
        method: "PUT",
        path: "/api/v1/admin/equipment/featured/order",
        body: { orderedIds: [7] },
      });
      assert.equal(stale.status, 409);
      assert.equal(stale.body.error.code, "ORDER_CONFLICT");

      // Regression: templates + required specifications still work together.
      const template = await fixture.call({
        method: "POST",
        path: "/api/v1/admin/categories/1/specification-templates",
        body: { name: "Power", valueType: "text", required: true },
      });
      assert.equal(template.status, 201, JSON.stringify(template.body));
      const specs = await fixture.call({
        method: "PUT",
        path: "/api/v1/admin/equipment/7/specifications",
        body: {
          specifications: [{ templateId: template.body.id, value: "220V" }],
        },
      });
      assert.equal(specs.status, 200, JSON.stringify(specs.body));
      const blockedCategoryChange = await fixture.call({
        method: "PATCH",
        path: "/api/v1/admin/equipment/7",
        body: { categoryId: 2 },
      });
      assert.equal(blockedCategoryChange.status, 409);
      assert.equal(
        blockedCategoryChange.body.error.code,
        "CATEGORY_CHANGE_WITH_SPECIFICATIONS",
      );

      // Regression: pricing contract remains intact.
      const pricing = await fixture.call({
        method: "PUT",
        path: "/api/v1/admin/equipment/7/pricing",
        body: { rates: [{ period: "daily", amount: "1500.00" }] },
      });
      assert.equal(pricing.status, 200, JSON.stringify(pricing.body));
      assert.equal(pricing.body.pricingMode, "rates");

      const image = await fixture.call({
        method: "POST",
        path: "/api/v1/admin/equipment/7/images",
        body: {
          fileName: "front.png",
          contentType: "image/png",
          dataBase64: pngBase64(),
        },
      });
      assert.equal(image.status, 201);

      // Archiving clears featured order and freezes media mutations while GET stays readable.
      const archived = await fixture.call({
        method: "POST",
        path: "/api/v1/admin/equipment/7/archive",
        body: {},
      });
      assert.equal(archived.status, 200);
      assert.equal(archived.body.featuredOrder, null);
      const featuredAfterArchive = await fixture.call({
        path: "/api/v1/admin/equipment/featured",
      });
      assert.deepEqual(
        featuredAfterArchive.body.items.map((item) => item.id),
        [9],
      );
      const readImages = await fixture.call({
        path: "/api/v1/admin/equipment/7/images",
      });
      assert.equal(readImages.status, 200);
      assert.equal(readImages.body.items.length, 1);
      const uploadArchived = await fixture.call({
        method: "POST",
        path: "/api/v1/admin/equipment/7/images",
        body: {
          fileName: "x.png",
          contentType: "image/png",
          dataBase64: pngBase64(),
        },
      });
      assert.equal(uploadArchived.status, 409);
      assert.equal(uploadArchived.body.error.code, "ARCHIVED_RECORD");
      const deleteArchived = await fixture.call({
        method: "DELETE",
        path: `/api/v1/admin/equipment/7/images/${image.body.id}`,
        body: {},
      });
      assert.equal(deleteArchived.status, 409);
      assert.equal(deleteArchived.body.error.code, "ARCHIVED_RECORD");
      assert.equal(
        fixture.providerState.calls.filter((entry) => entry.op === "destroy")
          .length,
        0,
      );
    } finally {
      await fixture.close();
    }
  });
});
