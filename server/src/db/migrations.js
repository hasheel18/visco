import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { createDbPool } from "./pool.js";

const MINIMUM_SERVER_VERSION = [8, 0, 16];
const ADVISORY_LOCK_NAME = "visco_migrations";
const LOCK_TIMEOUT_SECONDS = 10;
const migrationFileNamePattern =
  /^(\d{4})_([a-z0-9][a-z0-9_-]*)\.(up|down)\.sql$/;
const createTablePattern =
  /CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?`?([A-Za-z0-9_$]+)`?/gi;

const defaultMigrationsDirectory = fileURLToPath(
  new URL("../../../database/migrations/", import.meta.url),
);

export class MigrationError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "MigrationError";
    this.code = code;
  }
}

function compareVersions(left, right) {
  for (let index = 0; index < 3; index += 1) {
    if (left[index] !== right[index]) {
      return left[index] < right[index] ? -1 : 1;
    }
  }
  return 0;
}

export function parseServerVersion(raw) {
  const match = /^(\d+)\.(\d+)\.(\d+)/.exec(String(raw ?? "").trim());
  return match ? [Number(match[1]), Number(match[2]), Number(match[3])] : null;
}

export function isSupportedVersion(raw) {
  const parsed = parseServerVersion(raw);
  return (
    parsed !== null && compareVersions(parsed, MINIMUM_SERVER_VERSION) >= 0
  );
}

function assertSupportedVersion(raw) {
  const parsed = parseServerVersion(raw);
  const label = parsed ? parsed.join(".") : "unknown";
  if (!isSupportedVersion(raw)) {
    throw new MigrationError(
      "UNSUPPORTED_VERSION",
      `MySQL 8.0.16 or newer is required; server reported ${label}.`,
    );
  }
  return label;
}

export function parseMigrationFileName(fileName) {
  const match = migrationFileNamePattern.exec(String(fileName));
  if (!match) {
    return null;
  }
  return {
    version: match[1],
    name: match[2],
    direction: match[3],
  };
}

export function discoverMigrations(fileNames) {
  const byVersion = new Map();

  for (const fileName of fileNames) {
    const parsed = parseMigrationFileName(fileName);
    if (!parsed) {
      continue;
    }

    let entry = byVersion.get(parsed.version);
    if (!entry) {
      entry = {
        version: parsed.version,
        name: parsed.name,
        upFileName: null,
        downFileName: null,
      };
      byVersion.set(parsed.version, entry);
    }

    if (entry.name !== parsed.name) {
      throw new MigrationError(
        "INVALID_MIGRATION_SET",
        `Migration ${parsed.version} uses more than one name.`,
      );
    }

    const key = parsed.direction === "up" ? "upFileName" : "downFileName";
    if (entry[key]) {
      throw new MigrationError(
        "INVALID_MIGRATION_SET",
        `Migration ${parsed.version} has duplicate ${parsed.direction} files.`,
      );
    }
    entry[key] = fileName;
  }

  const migrations = [...byVersion.values()].sort((left, right) =>
    left.version.localeCompare(right.version),
  );

  for (const migration of migrations) {
    if (!migration.upFileName) {
      throw new MigrationError(
        "INVALID_MIGRATION_SET",
        `Migration ${migration.version} has no up file.`,
      );
    }
  }

  return migrations;
}

export function splitStatements(sql) {
  const statements = [];
  let current = "";
  let quote = null;

  const pushCurrent = () => {
    const statement = current.trim();
    if (statement) {
      statements.push(statement);
    }
    current = "";
  };

  for (let index = 0; index < sql.length; index += 1) {
    const character = sql[index];

    if (quote) {
      current += character;
      if (character === "\\") {
        current += sql[index + 1] ?? "";
        index += 1;
      } else if (character === quote) {
        quote = null;
      }
      continue;
    }

    if (character === "'" || character === '"' || character === "`") {
      quote = character;
      current += character;
      continue;
    }

    if (character === "-" && sql[index + 1] === "-") {
      while (index < sql.length && sql[index] !== "\n") {
        index += 1;
      }
      continue;
    }

    if (character === ";") {
      pushCurrent();
      continue;
    }

    current += character;
  }

  pushCurrent();
  return statements;
}

export function extractCreatedTables(sql) {
  const tables = [];
  let match;
  createTablePattern.lastIndex = 0;
  while ((match = createTablePattern.exec(sql)) !== null) {
    tables.push(match[1]);
  }
  return tables;
}

function checksumOf(sql) {
  return createHash("sha256").update(sql).digest("hex");
}

export async function loadMigrations({
  directory = defaultMigrationsDirectory,
  readDirectory = readdir,
  readFileText = readFile,
} = {}) {
  const fileNames = await readDirectory(directory);
  const discovered = discoverMigrations(fileNames);

  return Promise.all(
    discovered.map(async (migration) => {
      const upSql = await readFileText(
        path.join(directory, migration.upFileName),
        "utf8",
      );
      let downSql = null;
      if (migration.downFileName) {
        downSql = await readFileText(
          path.join(directory, migration.downFileName),
          "utf8",
        );
      }
      return {
        ...migration,
        upSql,
        downSql,
        checksum: checksumOf(upSql),
      };
    }),
  );
}

function formatTimestamp(value) {
  return value.toISOString().replace("T", " ").replace("Z", "");
}

function safeErrorCode(error) {
  return error && typeof error.code === "string" ? error.code : "UNKNOWN";
}

async function acquireLock(connection) {
  const [rows] = await connection.execute("SELECT GET_LOCK(?, ?) AS acquired", [
    ADVISORY_LOCK_NAME,
    LOCK_TIMEOUT_SECONDS,
  ]);
  if (rows[0]?.acquired !== 1) {
    throw new MigrationError(
      "LOCK_UNAVAILABLE",
      "Another migration runner holds the advisory lock.",
    );
  }
}

async function releaseLock(connection) {
  await connection.execute("SELECT RELEASE_LOCK(?)", [ADVISORY_LOCK_NAME]);
}

async function withLock(connection, operation) {
  await acquireLock(connection);
  try {
    return await operation();
  } finally {
    await releaseLock(connection);
  }
}

async function readServerVersion(connection) {
  const [rows] = await connection.execute("SELECT VERSION() AS version");
  return assertSupportedVersion(rows[0]?.version);
}

async function bootstrap(connection, timestamp) {
  await connection.query(
    `CREATE TABLE IF NOT EXISTS schema_migrations (
      id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
      version CHAR(4) NOT NULL,
      name VARCHAR(191) NOT NULL,
      checksum CHAR(64) NOT NULL,
      applied_at DATETIME(6) NOT NULL,
      PRIMARY KEY (id),
      UNIQUE KEY uq_schema_migrations_version (version)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`,
  );

  await connection.query(
    `CREATE TABLE IF NOT EXISTS schema_migrations_state (
      id TINYINT UNSIGNED NOT NULL,
      dirty TINYINT(1) NOT NULL DEFAULT 0,
      failed_version CHAR(4) NULL,
      failed_at DATETIME(6) NULL,
      in_progress_version CHAR(4) NULL,
      in_progress_at DATETIME(6) NULL,
      updated_at DATETIME(6) NOT NULL,
      PRIMARY KEY (id),
      CONSTRAINT chk_schema_migrations_state_id CHECK (id = 1)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`,
  );

  await connection.execute(
    `INSERT IGNORE INTO schema_migrations_state
      (id, dirty, updated_at) VALUES (1, 0, ?)`,
    [formatTimestamp(timestamp)],
  );
}

async function readState(connection) {
  const [rows] = await connection.execute(
    `SELECT dirty, failed_version, failed_at, in_progress_version, in_progress_at
      FROM schema_migrations_state WHERE id = 1`,
  );
  if (!rows[0]) {
    throw new MigrationError(
      "LEDGER_UNAVAILABLE",
      "Migration state row is missing.",
    );
  }
  return {
    dirty: Number(rows[0].dirty) === 1,
    failedVersion: rows[0].failed_version ?? null,
    failedAt: rows[0].failed_at ?? null,
    inProgressVersion: rows[0].in_progress_version ?? null,
    inProgressAt: rows[0].in_progress_at ?? null,
  };
}

async function markDirty(connection, version, timestamp) {
  await connection.execute(
    `UPDATE schema_migrations_state
      SET dirty = 1, failed_version = ?, failed_at = ?, updated_at = ?
      WHERE id = 1`,
    [version, formatTimestamp(timestamp), formatTimestamp(timestamp)],
  );
}

async function setInProgress(connection, migration, timestamp) {
  await connection.execute(
    `UPDATE schema_migrations_state
      SET in_progress_version = ?, in_progress_at = ?, updated_at = ?
      WHERE id = 1`,
    [migration.version, formatTimestamp(timestamp), formatTimestamp(timestamp)],
  );
}

async function clearInProgress(connection, timestamp) {
  await connection.execute(
    `UPDATE schema_migrations_state
      SET in_progress_version = NULL, in_progress_at = NULL, updated_at = ?
      WHERE id = 1`,
    [formatTimestamp(timestamp)],
  );
}

async function readApplied(connection) {
  const [rows] = await connection.execute(
    "SELECT version, name, checksum, applied_at FROM schema_migrations",
  );
  return new Map(
    rows.map((row) => [
      row.version,
      {
        version: row.version,
        name: row.name,
        checksum: row.checksum,
        appliedAt: row.applied_at,
      },
    ]),
  );
}

function validateApplied(migrations, appliedRows) {
  const mismatches = [];
  for (const migration of migrations) {
    const applied = appliedRows.get(migration.version);
    if (applied && applied.checksum !== migration.checksum) {
      mismatches.push(migration.version);
    }
  }

  if (mismatches.length > 0) {
    throw new MigrationError(
      "CHECKSUM_MISMATCH",
      `Applied migration checksum mismatch for ${mismatches.join(", ")}.`,
    );
  }

  const knownVersions = new Set(
    migrations.map((migration) => migration.version),
  );
  const missingFiles = [...appliedRows.keys()].filter(
    (version) => !knownVersions.has(version),
  );
  if (missingFiles.length > 0) {
    throw new MigrationError(
      "MISSING_MIGRATION_FILE",
      `Applied migrations without files: ${missingFiles.join(", ")}.`,
    );
  }
}

async function checkPartialApplication(connection, migration, timestamp) {
  const tables = extractCreatedTables(migration.upSql);
  if (tables.length === 0) {
    return;
  }

  const placeholders = tables.map(() => "?").join(", ");
  const [rows] = await connection.execute(
    `SELECT TABLE_NAME FROM information_schema.TABLES
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME IN (${placeholders})`,
    tables,
  );

  if (rows.length > 0) {
    await markDirty(connection, migration.version, timestamp);
    throw new MigrationError(
      "PARTIAL_APPLICATION",
      `Migration ${migration.version} appears partially applied; database marked DIRTY.`,
    );
  }
}

async function applyMigration(connection, migration, timestamp) {
  try {
    for (const statement of splitStatements(migration.upSql)) {
      await connection.query(statement);
    }

    await connection.execute(
      `INSERT INTO schema_migrations
        (version, name, checksum, applied_at) VALUES (?, ?, ?, ?)`,
      [
        migration.version,
        migration.name,
        migration.checksum,
        formatTimestamp(timestamp),
      ],
    );

    await clearInProgress(connection, timestamp);
  } catch (error) {
    await markDirty(connection, migration.version, timestamp);
    throw new MigrationError(
      "MIGRATION_FAILED",
      `Migration ${migration.version} failed (${safeErrorCode(error)}); database marked DIRTY. Restore a pre-migration backup to a fresh database.`,
    );
  }
}

export function createMigrationRunner({
  getConnection,
  discover = loadMigrations,
  now = () => new Date(),
} = {}) {
  if (typeof getConnection !== "function") {
    throw new MigrationError(
      "INVALID_RUNNER",
      "A getConnection function is required.",
    );
  }

  async function status() {
    const connection = await getConnection();
    try {
      return await withLock(connection, async () => {
        const serverVersion = await readServerVersion(connection);
        await bootstrap(connection, now());
        const state = await readState(connection);
        const migrations = await discover();
        const appliedRows = await readApplied(connection);
        const knownVersions = new Set(
          migrations.map((migration) => migration.version),
        );

        return {
          serverVersion,
          dirty: state.dirty,
          failedVersion: state.failedVersion,
          inProgressVersion: state.inProgressVersion,
          inProgressAt: state.inProgressAt,
          applied: migrations
            .filter((migration) => appliedRows.has(migration.version))
            .map((migration) => ({
              version: migration.version,
              name: migration.name,
              checksum: migration.checksum,
              appliedAt: appliedRows.get(migration.version).appliedAt,
            })),
          pending: migrations
            .filter((migration) => !appliedRows.has(migration.version))
            .map((migration) => ({
              version: migration.version,
              name: migration.name,
              checksum: migration.checksum,
            })),
          checksumMismatches: migrations
            .filter(
              (migration) =>
                appliedRows.has(migration.version) &&
                appliedRows.get(migration.version).checksum !==
                  migration.checksum,
            )
            .map((migration) => migration.version),
          missingMigrationFiles: [...appliedRows.keys()].filter(
            (version) => !knownVersions.has(version),
          ),
        };
      });
    } finally {
      connection.release();
    }
  }

  async function up() {
    const connection = await getConnection();
    try {
      return await withLock(connection, async () => {
        const serverVersion = await readServerVersion(connection);
        await bootstrap(connection, now());
        const state = await readState(connection);

        if (state.dirty) {
          throw new MigrationError(
            "DIRTY_DATABASE",
            `Database is DIRTY after migration ${state.failedVersion ?? "unknown"}. Restore a pre-migration backup to a fresh database; automatic recovery is not permitted.`,
          );
        }

        if (state.inProgressVersion) {
          await markDirty(connection, state.inProgressVersion, now());
          throw new MigrationError(
            "INTERRUPTED_MIGRATION",
            `Migration ${state.inProgressVersion} was interrupted; database marked DIRTY. Restore a pre-migration backup to a fresh database; automatic recovery is not permitted.`,
          );
        }

        const migrations = await discover();
        const appliedRows = await readApplied(connection);
        validateApplied(migrations, appliedRows);

        const applied = [];
        for (const migration of migrations) {
          if (appliedRows.has(migration.version)) {
            continue;
          }
          await checkPartialApplication(connection, migration, now());
          await setInProgress(connection, migration, now());
          await applyMigration(connection, migration, now());
          applied.push({
            version: migration.version,
            name: migration.name,
            checksum: migration.checksum,
          });
        }

        return {
          serverVersion,
          applied,
          skipped: migrations.length - applied.length,
          dirty: false,
        };
      });
    } finally {
      connection.release();
    }
  }

  return Object.freeze({ status, up });
}

export function createProductionMigrationRunner(config) {
  if (!config?.migrationUser) {
    throw new MigrationError(
      "MISSING_MIGRATION_CREDENTIALS",
      "DB_MIGRATION_USER is required for migrations.",
    );
  }
  if (config.migrationPassword === null) {
    throw new MigrationError(
      "MISSING_MIGRATION_CREDENTIALS",
      "DB_MIGRATION_PASSWORD is required for migrations.",
    );
  }

  const db = createDbPool();
  const pool = db.getPool({
    ...config,
    user: config.migrationUser,
    password: config.migrationPassword,
  });

  return {
    runner: createMigrationRunner({
      getConnection: async () => pool.getConnection(),
    }),
    close: db.closePool,
  };
}
