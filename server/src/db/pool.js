import mysql from "mysql2/promise";

export function createDbPool({ createPool = mysql.createPool } = {}) {
  let pool = null;

  function getPool(config) {
    if (!config) {
      throw new Error("Database configuration is required to create the pool.");
    }

    if (!pool) {
      pool = createPool({
        host: config.host,
        port: config.port,
        user: config.user,
        password: config.password,
        database: config.name,
        connectionLimit: config.connectionLimit,
        connectTimeout: config.connectTimeout,
        ssl: config.ssl,
        multipleStatements: false,
      });
    }

    return pool;
  }

  async function ping(config) {
    const activePool = getPool(config);
    const [rows] = await activePool.query("SELECT 1 AS ok");
    return rows[0]?.ok === 1;
  }

  async function closePool() {
    if (!pool) {
      return;
    }

    const activePool = pool;
    pool = null;
    await activePool.end();
  }

  return Object.freeze({ getPool, ping, closePool });
}

export const dbPool = createDbPool();
