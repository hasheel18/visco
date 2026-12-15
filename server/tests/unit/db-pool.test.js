import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { createDbPool, dbPool } from "../../src/db/pool.js";

const config = Object.freeze({
  host: "127.0.0.1",
  port: 3306,
  user: "visco_app",
  password: "local-only-placeholder",
  name: "visco_test",
  connectionLimit: 7,
  connectTimeout: 5000,
  ssl: false,
});

function createMockPool({
  queryResult = [[{ ok: 1 }], []],
  queryError = null,
} = {}) {
  const calls = { query: [], end: 0 };

  return {
    calls,
    pool: {
      async query(sql) {
        calls.query.push(sql);
        if (queryError) {
          throw queryError;
        }
        return queryResult;
      },
      async end() {
        calls.end += 1;
      },
    },
  };
}

describe("createDbPool", () => {
  it("does not create a pool when the factory is constructed", () => {
    let createCount = 0;
    const db = createDbPool({
      createPool: () => {
        createCount += 1;
        return createMockPool().pool;
      },
    });

    assert.equal(createCount, 0);
    assert.equal(typeof db.getPool, "function");
    assert.equal(typeof db.ping, "function");
    assert.equal(typeof db.closePool, "function");
  });

  it("creates the pool lazily and reuses it", () => {
    const createCalls = [];
    const mock = createMockPool();
    const db = createDbPool({
      createPool: (options) => {
        createCalls.push(options);
        return mock.pool;
      },
    });

    const first = db.getPool(config);
    const second = db.getPool(config);

    assert.equal(first, mock.pool);
    assert.equal(second, mock.pool);
    assert.equal(createCalls.length, 1);
  });

  it("forwards approved configuration options only", () => {
    const createCalls = [];
    const mock = createMockPool();
    const db = createDbPool({
      createPool: (options) => {
        createCalls.push(options);
        return mock.pool;
      },
    });

    db.getPool(config);

    assert.deepEqual(createCalls[0], {
      host: "127.0.0.1",
      port: 3306,
      user: "visco_app",
      password: "local-only-placeholder",
      database: "visco_test",
      connectionLimit: 7,
      connectTimeout: 5000,
      ssl: false,
      multipleStatements: false,
    });
  });

  it("throws a safe error when configuration is missing", () => {
    const db = createDbPool({ createPool: () => createMockPool().pool });

    assert.throws(() => db.getPool(), {
      message: /Database configuration is required to create the pool/,
    });
  });

  it("pings with SELECT 1 and reports success", async () => {
    const mock = createMockPool();
    const db = createDbPool({ createPool: () => mock.pool });

    const result = await db.ping(config);

    assert.equal(result, true);
    assert.deepEqual(mock.calls.query, ["SELECT 1 AS ok"]);
  });

  it("reports an unsuccessful ping", async () => {
    const mock = createMockPool({ queryResult: [[{ ok: 0 }], []] });
    const db = createDbPool({ createPool: () => mock.pool });

    assert.equal(await db.ping(config), false);
  });

  it("propagates ping failures without hiding them", async () => {
    const mock = createMockPool({ queryError: new Error("query failed") });
    const db = createDbPool({ createPool: () => mock.pool });

    await assert.rejects(() => db.ping(config), /query failed/);
  });

  it("handles close on an uninitialized pool safely", async () => {
    const mock = createMockPool();
    const db = createDbPool({ createPool: () => mock.pool });

    await db.closePool();

    assert.equal(mock.calls.end, 0);
  });

  it("closes once and allows a later re-initialization", async () => {
    let createCount = 0;
    const mock = createMockPool();
    const db = createDbPool({
      createPool: () => {
        createCount += 1;
        return mock.pool;
      },
    });

    await db.ping(config);
    await db.closePool();
    await db.closePool();

    assert.equal(mock.calls.end, 1);
    assert.equal(createCount, 1);

    db.getPool(config);
    assert.equal(createCount, 2);
  });
});

describe("dbPool singleton", () => {
  it("exposes the factory API without creating a pool at import time", () => {
    assert.equal(typeof dbPool.getPool, "function");
    assert.equal(typeof dbPool.ping, "function");
    assert.equal(typeof dbPool.closePool, "function");
  });
});
