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
const periodOrder = ["hourly", "daily", "weekly", "monthly"];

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
    async findForUpdate(id, activeConnection) {
      assert.equal(activeConnection, connection);
      return this.findById(id);
    },
    async findById(id) {
      const row = stores.categories.find((item) => item.id === id);
      return row ? { ...row } : null;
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
    async update({ id, ...patch }) {
      const row = stores.equipment.find((item) => item.id === id);
      Object.assign(row, {
        category_id: patch.categoryId ?? row.category_id,
        name: patch.name ?? row.name,
        slug: patch.slug ?? row.slug,
        description:
          patch.description !== undefined ? patch.description : row.description,
        tracking_mode: patch.trackingMode ?? row.tracking_mode,
        pricing_mode: patch.pricingMode ?? row.pricing_mode,
        updated_at: patch.now,
      });
    },
    async archive({ id, now: at }) {
      const row = stores.equipment.find((item) => item.id === id);
      if (row.archived_at !== null) return false;
      row.archived_at = at;
      row.updated_at = at;
      return true;
    },
  };
  const equipmentPricingRepository = {
    async findByEquipment(equipmentId) {
      return stores.equipmentPricing
        .filter((row) => row.equipment_id === equipmentId)
        .sort(
          (a, b) =>
            periodOrder.indexOf(a.period) - periodOrder.indexOf(b.period) ||
            a.id - b.id,
        )
        .map((row) => ({ ...row }));
    },
    async findForUpdateByEquipment(equipmentId, activeConnection) {
      assert.equal(activeConnection, connection);
      return stores.equipmentPricing
        .filter((row) => row.equipment_id === equipmentId)
        .sort((a, b) => a.id - b.id)
        .map((row) => ({ ...row }));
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
      if (
        stores.equipmentPricing.some(
          (row) => row.equipment_id === equipmentId && row.period === period,
        )
      ) {
        const error = new Error("duplicate");
        error.code = "ER_DUP_ENTRY";
        throw error;
      }
      const id = stores.nextPricingId++;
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
    categories: [{ id: 1, archived_at: null, parent_id: null }],
    equipment: [],
    equipmentPricing: [],
    specifications: [],
    nextEquipmentId: 1,
    nextPricingId: 1,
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

  return { baseUrl, stores, catalogueRepositories, close, login, call };
}

describe("admin equipment pricing API", () => {
  it("enforces verified sessions, CSRF, Origin and Fetch Metadata", async () => {
    const fixture = await createFixture();
    try {
      const unauthenticated = await request(fixture.baseUrl, {
        path: "/api/v1/admin/equipment/1/pricing",
      });
      assert.equal(unauthenticated.status, 401);
      assert.equal(unauthenticated.body.error.code, "UNAUTHORIZED");

      const noCsrf = await fixture.call({
        method: "PUT",
        path: "/api/v1/admin/equipment/1/pricing",
        body: { rates: [{ period: "hourly", amount: "1500.00" }] },
        token: "invalid",
      });
      assert.equal(noCsrf.status, 403);
      assert.equal(noCsrf.body.error.code, "CSRF_INVALID");

      const badOrigin = await fixture.call({
        method: "PUT",
        path: "/api/v1/admin/equipment/1/pricing",
        body: { rates: [{ period: "hourly", amount: "1500.00" }] },
        originHeader: "https://evil.example.test",
      });
      assert.equal(badOrigin.status, 403);
      assert.equal(badOrigin.body.error.code, "ORIGIN_INVALID");

      const badFetchSite = await fixture.call({
        method: "GET",
        path: "/api/v1/admin/equipment/1/pricing",
        secFetchSite: "cross-site",
      });
      assert.equal(badFetchSite.status, 403);
      assert.equal(badFetchSite.body.error.code, "FETCH_SITE_INVALID");

      const badContentType = await fixture.call({
        method: "PUT",
        path: "/api/v1/admin/equipment/1/pricing",
        body: { rates: [{ period: "hourly", amount: "1500.00" }] },
        contentType: "text/plain",
      });
      assert.equal(badContentType.status, 403);
      assert.equal(badContentType.body.error.code, "CONTENT_TYPE_INVALID");

      const result = await fixture.call({
        method: "GET",
        path: "/api/v1/admin/equipment/999/pricing",
      });
      assert.equal(result.status, 404);
      assert.equal(result.body.error.code, "NOT_FOUND");
      assert.equal(result.headers.get("cache-control"), "no-store");
      assert.ok(result.csrf);

      const health = await request(fixture.baseUrl);
      assert.equal(health.status, 200);
      assert.equal(health.body.status, "ok");
    } finally {
      await fixture.close();
    }
  });

  it("enforces POST rates invariant and serves exact PricingDTOs on GET", async () => {
    const fixture = await createFixture();
    try {
      const missingRates = await fixture.call({
        method: "POST",
        path: "/api/v1/admin/equipment",
        body: {
          categoryId: 1,
          name: "No Rates",
          trackingMode: "individual",
          pricingMode: "rates",
        },
      });
      assert.equal(missingRates.status, 400);
      assert.equal(missingRates.body.error.code, "VALIDATION_ERROR");
      assert.equal(fixture.stores.equipment.length, 0);

      const inquiryWithRates = await fixture.call({
        method: "POST",
        path: "/api/v1/admin/equipment",
        body: {
          categoryId: 1,
          name: "Inquiry With Rates",
          trackingMode: "individual",
          pricingMode: "inquiry_only",
          rates: [{ period: "hourly", amount: "500.00" }],
        },
      });
      assert.equal(inquiryWithRates.status, 400);
      assert.equal(inquiryWithRates.body.error.code, "VALIDATION_ERROR");

      const inquiry = await fixture.call({
        method: "POST",
        path: "/api/v1/admin/equipment",
        body: {
          categoryId: 1,
          name: "Inquiry Only",
          trackingMode: "bulk",
          pricingMode: "inquiry_only",
        },
      });
      assert.equal(inquiry.status, 201, JSON.stringify(inquiry.body));
      const inquiryPricing = await fixture.call({
        path: `/api/v1/admin/equipment/${inquiry.body.id}/pricing`,
      });
      assert.equal(inquiryPricing.status, 200);
      assert.deepEqual(inquiryPricing.body, {
        pricingMode: "inquiry_only",
        currency: "LKR",
        rates: [],
      });

      const rated = await fixture.call({
        method: "POST",
        path: "/api/v1/admin/equipment",
        body: {
          categoryId: 1,
          name: "Spot Light",
          trackingMode: "individual",
          pricingMode: "rates",
          rates: [{ period: "hourly", amount: "1500" }],
        },
      });
      assert.equal(rated.status, 201, JSON.stringify(rated.body));
      const id = rated.body.id;

      const pricing = await fixture.call({
        path: `/api/v1/admin/equipment/${id}/pricing`,
      });
      assert.equal(pricing.status, 200);
      assert.equal(pricing.body.pricingMode, "rates");
      assert.equal(pricing.body.currency, "LKR");
      assert.equal(pricing.body.rates.length, 1);
      assert.deepEqual(Object.keys(pricing.body.rates[0]).sort(), [
        "active",
        "amount",
        "createdAt",
        "id",
        "period",
        "updatedAt",
      ]);
      assert.equal(pricing.body.rates[0].amount, "1500.00");
      assert.equal(pricing.body.rates[0].active, true);

      // Archived equipment pricing remains readable without mutation.
      const archived = await fixture.call({
        method: "POST",
        path: `/api/v1/admin/equipment/${id}/archive`,
        body: {},
      });
      assert.equal(archived.status, 200);
      const archivedPricing = await fixture.call({
        path: `/api/v1/admin/equipment/${id}/pricing`,
      });
      assert.equal(archivedPricing.status, 200);
      assert.equal(archivedPricing.body.rates[0].amount, "1500.00");
      assert.equal(fixture.stores.equipmentPricing[0].active, 1);
    } finally {
      await fixture.close();
    }
  });

  it("supports declarative PUT pricing, transitions and PATCH deactivation", async () => {
    const fixture = await createFixture();
    try {
      const created = await fixture.call({
        method: "POST",
        path: "/api/v1/admin/equipment",
        body: {
          categoryId: 1,
          name: "Gen Set",
          trackingMode: "individual",
          pricingMode: "inquiry_only",
        },
      });
      assert.equal(created.status, 201, JSON.stringify(created.body));
      const id = created.body.id;

      const empty = await fixture.call({
        method: "PUT",
        path: `/api/v1/admin/equipment/${id}/pricing`,
        body: { rates: [] },
      });
      assert.equal(empty.status, 400);
      assert.equal(empty.body.error.code, "VALIDATION_ERROR");

      const duplicate = await fixture.call({
        method: "PUT",
        path: `/api/v1/admin/equipment/${id}/pricing`,
        body: {
          rates: [
            { period: "hourly", amount: "1500.00" },
            { period: "hourly", amount: "1600.00" },
          ],
        },
      });
      assert.equal(duplicate.status, 400);
      assert.equal(duplicate.body.error.code, "VALIDATION_ERROR");

      const invalidAmount = await fixture.call({
        method: "PUT",
        path: `/api/v1/admin/equipment/${id}/pricing`,
        body: { rates: [{ period: "hourly", amount: "0" }] },
      });
      assert.equal(invalidAmount.status, 400);
      assert.equal(invalidAmount.body.error.code, "VALIDATION_ERROR");

      const activated = await fixture.call({
        method: "PUT",
        path: `/api/v1/admin/equipment/${id}/pricing`,
        body: {
          rates: [
            { period: "monthly", amount: "200000" },
            { period: "hourly", amount: "1500.5" },
            { period: "daily", amount: "12000.00" },
            { period: "weekly", amount: "70000.00" },
          ],
        },
      });
      assert.equal(activated.status, 200, JSON.stringify(activated.body));
      assert.equal(activated.body.pricingMode, "rates");
      assert.deepEqual(
        activated.body.rates.map((row) => [row.period, row.amount, row.active]),
        [
          ["hourly", "1500.50", true],
          ["daily", "12000.00", true],
          ["weekly", "70000.00", true],
          ["monthly", "200000.00", true],
        ],
      );
      assert.equal(fixture.stores.equipmentPricing.length, 4);

      // Omitted active periods are deactivated; supplied existing rows are updated/reactivated without INSERT.
      const updated = await fixture.call({
        method: "PUT",
        path: `/api/v1/admin/equipment/${id}/pricing`,
        body: {
          rates: [
            { period: "hourly", amount: "1750.00" },
            { period: "weekly", amount: "75000.00" },
          ],
        },
      });
      assert.equal(updated.status, 200, JSON.stringify(updated.body));
      assert.deepEqual(
        updated.body.rates.map((row) => [row.period, row.amount, row.active]),
        [
          ["hourly", "1750.00", true],
          ["daily", "12000.00", false],
          ["weekly", "75000.00", true],
          ["monthly", "200000.00", false],
        ],
      );
      assert.equal(fixture.stores.equipmentPricing.length, 4);

      const reactivated = await fixture.call({
        method: "PUT",
        path: `/api/v1/admin/equipment/${id}/pricing`,
        body: {
          rates: [
            { period: "hourly", amount: "1750.00" },
            { period: "daily", amount: "13000.00" },
          ],
        },
      });
      assert.equal(reactivated.status, 200);
      assert.equal(fixture.stores.equipmentPricing.length, 4);
      assert.equal(
        reactivated.body.rates.find((row) => row.period === "daily").amount,
        "13000.00",
      );
      assert.equal(
        reactivated.body.rates.find((row) => row.period === "daily").active,
        true,
      );

      const mixedPatch = await fixture.call({
        method: "PATCH",
        path: `/api/v1/admin/equipment/${id}`,
        body: { name: "Updated Gen Set", pricingMode: "inquiry_only" },
      });
      assert.equal(mixedPatch.status, 200, JSON.stringify(mixedPatch.body));
      assert.equal(mixedPatch.body.name, "Updated Gen Set");
      assert.equal(mixedPatch.body.pricingMode, "inquiry_only");
      assert.equal(
        fixture.stores.equipmentPricing.filter((row) => row.active === 1)
          .length,
        0,
      );

      const forbiddenTransition = await fixture.call({
        method: "PATCH",
        path: `/api/v1/admin/equipment/${id}`,
        body: { pricingMode: "rates" },
      });
      assert.equal(forbiddenTransition.status, 409);
      assert.equal(
        forbiddenTransition.body.error.code,
        "PRICING_TRANSITION_INVALID",
      );

      const patchRatesField = await fixture.call({
        method: "PATCH",
        path: `/api/v1/admin/equipment/${id}`,
        body: { rates: [{ period: "hourly", amount: "10.00" }] },
      });
      assert.equal(patchRatesField.status, 400);
      assert.equal(patchRatesField.body.error.code, "VALIDATION_ERROR");

      const idempotentRates = await fixture.call({
        method: "PATCH",
        path: `/api/v1/admin/equipment/${id}`,
        body: { pricingMode: "rates" },
      });
      assert.equal(idempotentRates.status, 409);
      assert.equal(
        idempotentRates.body.error.code,
        "PRICING_TRANSITION_INVALID",
      );

      const archived = await fixture.call({
        method: "POST",
        path: `/api/v1/admin/equipment/${id}/archive`,
        body: {},
      });
      assert.equal(archived.status, 200);
      const archivedPut = await fixture.call({
        method: "PUT",
        path: `/api/v1/admin/equipment/${id}/pricing`,
        body: { rates: [{ period: "hourly", amount: "100.00" }] },
      });
      assert.equal(archivedPut.status, 409);
      assert.equal(archivedPut.body.error.code, "ARCHIVED_RECORD");
    } finally {
      await fixture.close();
    }
  });

  it("maps unexpected duplicate-key races to PRICING_CONFLICT", async () => {
    const fixture = await createFixture();
    try {
      const created = await fixture.call({
        method: "POST",
        path: "/api/v1/admin/equipment",
        body: {
          categoryId: 1,
          name: "Conflict Rig",
          trackingMode: "individual",
          pricingMode: "inquiry_only",
        },
      });
      assert.equal(created.status, 201);
      const id = created.body.id;

      // Simulate a racing insert that appears after the locked read.
      const repo = fixture.catalogueRepositories.equipmentPricingRepository;
      repo.findForUpdateByEquipment = async () => [];
      repo.insert = async () => {
        const error = new Error("duplicate");
        error.code = "ER_DUP_ENTRY";
        throw error;
      };

      const result = await fixture.call({
        method: "PUT",
        path: `/api/v1/admin/equipment/${id}/pricing`,
        body: { rates: [{ period: "hourly", amount: "1500.00" }] },
      });
      assert.equal(result.status, 409);
      assert.equal(result.body.error.code, "PRICING_CONFLICT");
      assert.equal(fixture.stores.equipment[0].pricing_mode, "inquiry_only");
      assert.equal(fixture.stores.equipmentPricing.length, 0);
    } finally {
      await fixture.close();
    }
  });
});
