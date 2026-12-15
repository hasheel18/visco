import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import path from "node:path";
import { describe, it } from "node:test";

import {
  MigrationError,
  createMigrationRunner,
  createProductionMigrationRunner,
  discoverMigrations,
  extractCreatedTables,
  isSupportedVersion,
  loadMigrations,
  parseMigrationFileName,
  parseServerVersion,
  splitStatements,
} from "../../src/db/migrations.js";

const checksumA = createHash("sha256")
  .update("CREATE TABLE a (id INT);")
  .digest("hex");
const checksumB = createHash("sha256")
  .update("ALTER TABLE a ADD COLUMN b INT;")
  .digest("hex");

function testMigrations() {
  return [
    {
      version: "0001",
      name: "initial",
      upFileName: "0001_initial.up.sql",
      downFileName: "0001_initial.down.sql",
      upSql: "CREATE TABLE a (id INT);",
      downSql: "DROP TABLE a;",
      checksum: checksumA,
    },
    {
      version: "0002",
      name: "more",
      upFileName: "0002_more.up.sql",
      downFileName: null,
      upSql: "ALTER TABLE a ADD COLUMN b INT;",
      downSql: null,
      checksum: checksumB,
    },
  ];
}

function createConnection(options = {}) {
  const {
    version = "8.0.36",
    lockAcquired = 1,
    dirty = false,
    failedVersion = null,
    inProgressVersion = null,
    inProgressAt = null,
    appliedRows = [],
    existingTables = [],
    failOnSql = null,
  } = options;
  const calls = [];

  const handle = async (sql, values) => {
    calls.push({ sql, values });
    if (failOnSql?.(sql)) {
      throw failOnSql(sql);
    }
    if (sql.includes("GET_LOCK")) {
      return [[{ acquired: lockAcquired }]];
    }
    if (sql.includes("RELEASE_LOCK")) {
      return [[{ 1: 1 }]];
    }
    if (sql.includes("VERSION()")) {
      return [[{ version }]];
    }
    if (sql.includes("FROM schema_migrations_state")) {
      return [
        [
          {
            dirty: dirty ? 1 : 0,
            failed_version: failedVersion,
            failed_at: null,
            in_progress_version: inProgressVersion,
            in_progress_at: inProgressAt,
          },
        ],
      ];
    }
    if (sql.includes("FROM schema_migrations")) {
      return [appliedRows, []];
    }
    if (sql.includes("information_schema.TABLES")) {
      return [existingTables.map((name) => ({ TABLE_NAME: name })), []];
    }
    return [[], []];
  };

  return {
    calls,
    connection: {
      query: handle,
      execute: handle,
      release() {
        calls.push({ sql: "RELEASE_CONNECTION", values: undefined });
      },
    },
  };
}

function runnerFor(connection, migrations = testMigrations()) {
  return createMigrationRunner({
    getConnection: async () => connection,
    discover: async () => migrations,
    now: () => new Date("2026-12-14T12:00:00.000Z"),
  });
}

describe("migration file discovery", () => {
  it("parses valid migration filenames and rejects invalid ones", () => {
    assert.deepEqual(parseMigrationFileName("0001_initial.up.sql"), {
      version: "0001",
      name: "initial",
      direction: "up",
    });
    assert.deepEqual(parseMigrationFileName("0002_add_specs.down.sql"), {
      version: "0002",
      name: "add_specs",
      direction: "down",
    });
    assert.equal(parseMigrationFileName("README.md"), null);
    assert.equal(parseMigrationFileName("1_initial.up.sql"), null);
  });

  it("discovers, orders and pairs migration files", () => {
    const discovered = discoverMigrations([
      "0002_more.up.sql",
      "notes.txt",
      "0001_initial.down.sql",
      "0001_initial.up.sql",
    ]);

    assert.deepEqual(
      discovered.map((migration) => migration.version),
      ["0001", "0002"],
    );
    assert.equal(discovered[0].downFileName, "0001_initial.down.sql");
    assert.equal(discovered[1].downFileName, null);
  });

  it("rejects duplicate, orphaned and conflicting migration files", () => {
    assert.throws(
      () => discoverMigrations(["0001_a.up.sql", "0001_b.up.sql"]),
      MigrationError,
    );
    assert.throws(
      () => discoverMigrations(["0001_a.down.sql"]),
      MigrationError,
    );
    assert.throws(
      () => discoverMigrations(["0001_a.up.sql", "0001_a.up.sql"]),
      MigrationError,
    );
  });

  it("loads SQL and computes SHA-256 checksums", async () => {
    const directory = "/migrations";
    const files = {
      [path.join(directory, "0001_initial.up.sql")]: "CREATE TABLE a (id INT);",
      [path.join(directory, "0001_initial.down.sql")]: "DROP TABLE a;",
      [path.join(directory, "0002_more.up.sql")]:
        "ALTER TABLE a ADD COLUMN b INT;",
      [path.join(directory, "README.md")]: "ignored",
    };

    const migrations = await loadMigrations({
      directory,
      readDirectory: async () =>
        Object.keys(files).map((filePath) => path.basename(filePath)),
      readFileText: async (filePath) => files[filePath],
    });

    assert.equal(migrations.length, 2);
    assert.equal(migrations[0].checksum, checksumA);
    assert.equal(migrations[1].checksum, checksumB);
    assert.equal(migrations[0].downSql, "DROP TABLE a;");
    assert.equal(migrations[1].downSql, null);
  });
});

describe("SQL helpers", () => {
  it("splits statements while ignoring comments and quoted semicolons", () => {
    const statements = splitStatements(
      "-- a comment with ; semicolon\nCREATE TABLE a (label TEXT);\n" +
        "INSERT INTO a (label) VALUES ('x;y');",
    );

    assert.deepEqual(statements, [
      "CREATE TABLE a (label TEXT)",
      "INSERT INTO a (label) VALUES ('x;y')",
    ]);
  });

  it("extracts created table names for partial-application checks", () => {
    assert.deepEqual(
      extractCreatedTables(
        "CREATE TABLE IF NOT EXISTS `admins` (id INT); CREATE TABLE equipment (id INT);",
      ),
      ["admins", "equipment"],
    );
  });
});

describe("server version validation", () => {
  it("parses and compares versions correctly", () => {
    assert.deepEqual(parseServerVersion("8.0.36-log"), [8, 0, 36]);
    assert.deepEqual(parseServerVersion("unknown"), null);
    assert.equal(isSupportedVersion("8.0.16"), true);
    assert.equal(isSupportedVersion("8.0.15"), false);
    assert.equal(isSupportedVersion("5.7.44"), false);
    assert.equal(isSupportedVersion("unknown"), false);
  });

  it("refuses to migrate on an unsupported server version", async () => {
    const { calls, connection } = createConnection({ version: "5.7.44" });

    await assert.rejects(() => runnerFor(connection).up(), {
      code: "UNSUPPORTED_VERSION",
      message: /MySQL 8.0.16 or newer is required; server reported 5\.7\.44/,
    });
    assert.equal(
      calls.some((call) => call.sql.startsWith("CREATE TABLE")),
      false,
    );
    assert.equal(calls.at(-1).sql, "RELEASE_CONNECTION");
  });
});

describe("advisory locking", () => {
  it("holds and reliably releases the migration lock", async () => {
    const { calls, connection } = createConnection();

    await runnerFor(connection).up();

    assert.equal(
      calls.some((call) => call.sql.includes("GET_LOCK")),
      true,
    );
    assert.equal(
      calls.some((call) => call.sql.includes("RELEASE_LOCK")),
      true,
    );
    assert.equal(calls.at(-1).sql, "RELEASE_CONNECTION");
  });

  it("blocks a second runner and releases the connection", async () => {
    const { calls, connection } = createConnection({ lockAcquired: 0 });

    await assert.rejects(() => runnerFor(connection).up(), {
      code: "LOCK_UNAVAILABLE",
    });
    assert.equal(
      calls.some((call) => call.sql.includes("RELEASE_LOCK")),
      false,
    );
    assert.equal(calls.at(-1).sql, "RELEASE_CONNECTION");
  });
});

describe("migration status", () => {
  it("reports applied, pending, dirty and mismatch information without executing SQL files", async () => {
    const { calls, connection } = createConnection({
      appliedRows: [
        {
          version: "0001",
          name: "initial",
          checksum: checksumA,
          appliedAt: "2026-12-14 12:00:00.000",
        },
      ],
    });

    const result = await runnerFor(connection).status();

    assert.equal(result.serverVersion, "8.0.36");
    assert.equal(result.dirty, false);
    assert.deepEqual(
      result.applied.map((item) => item.version),
      ["0001"],
    );
    assert.deepEqual(
      result.pending.map((item) => item.version),
      ["0002"],
    );
    assert.deepEqual(result.checksumMismatches, []);
    assert.deepEqual(result.missingMigrationFiles, []);
    assert.equal(
      calls.some((call) => call.sql === "CREATE TABLE a (id INT)"),
      false,
    );
    assert.equal(calls.at(-1).sql, "RELEASE_CONNECTION");
  });

  it("reports a dirty state without attempting recovery", async () => {
    const { connection } = createConnection({
      dirty: true,
      failedVersion: "0001",
    });

    const result = await runnerFor(connection).status();

    assert.equal(result.dirty, true);
    assert.equal(result.failedVersion, "0001");
  });
});

describe("migration up", () => {
  it("applies pending migrations in order and records the ledger afterwards", async () => {
    const { calls, connection } = createConnection();

    const result = await runnerFor(connection).up();

    assert.deepEqual(
      result.applied.map((item) => item.version),
      ["0001", "0002"],
    );
    assert.equal(result.skipped, 0);
    assert.equal(result.dirty, false);

    const ledgerInserts = calls.filter((call) =>
      call.sql.includes("INSERT INTO schema_migrations\n"),
    );
    assert.equal(ledgerInserts.length, 2);
    assert.deepEqual(ledgerInserts[0].values, [
      "0001",
      "initial",
      checksumA,
      "2026-12-14 12:00:00.000",
    ]);
    assert.equal(
      calls.some((call) => call.sql === "DROP TABLE a;"),
      false,
    );
  });

  it("is idempotent when every migration is already applied", async () => {
    const { calls, connection } = createConnection({
      appliedRows: [
        {
          version: "0001",
          name: "initial",
          checksum: checksumA,
          appliedAt: "x",
        },
        { version: "0002", name: "more", checksum: checksumB, appliedAt: "x" },
      ],
    });

    const result = await runnerFor(connection).up();

    assert.deepEqual(result.applied, []);
    assert.equal(result.skipped, 2);
    assert.equal(
      calls.some((call) => call.sql === "CREATE TABLE a (id INT)"),
      false,
    );
  });

  it("marks the database DIRTY when a statement fails and does not record the ledger", async () => {
    const { calls, connection } = createConnection({
      failOnSql: (sql) =>
        sql === "CREATE TABLE a (id INT)" ? new Error("boom") : null,
    });

    await assert.rejects(() => runnerFor(connection).up(), {
      code: "MIGRATION_FAILED",
      message: /database marked DIRTY/,
    });
    assert.equal(
      calls.some((call) => call.sql.includes("UPDATE schema_migrations_state")),
      true,
    );
    assert.equal(
      calls.some((call) =>
        call.sql.includes("INSERT INTO schema_migrations\n"),
      ),
      false,
    );
    assert.equal(calls.at(-1).sql, "RELEASE_CONNECTION");
  });

  it("blocks all later migration runs while the database is DIRTY", async () => {
    const { calls, connection } = createConnection({
      dirty: true,
      failedVersion: "0001",
    });

    await assert.rejects(() => runnerFor(connection).up(), {
      code: "DIRTY_DATABASE",
    });
    assert.equal(
      calls.some((call) => call.sql === "CREATE TABLE a (id INT)"),
      false,
    );
  });

  it("detects partial DDL applied without a ledger record", async () => {
    const { calls, connection } = createConnection({ existingTables: ["a"] });

    await assert.rejects(() => runnerFor(connection).up(), {
      code: "PARTIAL_APPLICATION",
    });
    assert.equal(
      calls.some((call) => call.sql.includes("UPDATE schema_migrations_state")),
      true,
    );
    assert.equal(
      calls.some((call) => call.sql === "CREATE TABLE a (id INT)"),
      false,
    );
  });

  it("refuses a checksum mismatch before executing any migration", async () => {
    const { calls, connection } = createConnection({
      appliedRows: [
        {
          version: "0001",
          name: "initial",
          checksum: "tampered",
          appliedAt: "x",
        },
      ],
    });

    await assert.rejects(() => runnerFor(connection).up(), {
      code: "CHECKSUM_MISMATCH",
    });
    assert.equal(
      calls.some((call) => call.sql === "ALTER TABLE a ADD COLUMN b INT"),
      false,
    );
  });

  it("refuses applied migrations whose files are missing", async () => {
    const { calls, connection } = createConnection({
      appliedRows: [
        { version: "0099", name: "gone", checksum: "x", appliedAt: "x" },
      ],
    });

    await assert.rejects(() => runnerFor(connection).up(), {
      code: "MISSING_MIGRATION_FILE",
    });
    assert.equal(
      calls.some((call) => call.sql === "CREATE TABLE a (id INT)"),
      false,
    );
  });

  it("never executes a down migration automatically", async () => {
    const { calls, connection } = createConnection();

    await runnerFor(connection).up();

    assert.equal(
      calls.some((call) => String(call.sql).includes("DROP TABLE")),
      false,
    );
  });

  it("persists the in-progress marker before any migration statement executes", async () => {
    const { calls, connection } = createConnection();

    await runnerFor(connection).up();

    const markerIndex = calls.findIndex((call) =>
      call.sql.includes("in_progress_version = ?"),
    );
    const statementIndex = calls.findIndex(
      (call) => call.sql === "CREATE TABLE a (id INT)",
    );
    assert.equal(markerIndex !== -1, true);
    assert.equal(statementIndex !== -1, true);
    assert.equal(markerIndex < statementIndex, true);
    assert.deepEqual(calls[markerIndex].values, [
      "0001",
      "2026-12-14 12:00:00.000",
      "2026-12-14 12:00:00.000",
    ]);
  });

  it("clears the marker only after each ledger entry is recorded", async () => {
    const { calls, connection } = createConnection();

    await runnerFor(connection).up();

    const clearIndexes = calls
      .map((call, index) =>
        call.sql.includes("in_progress_version = NULL") ? index : -1,
      )
      .filter((index) => index !== -1);
    const ledgerIndexes = calls
      .map((call, index) =>
        call.sql.includes("INSERT INTO schema_migrations\n") ? index : -1,
      )
      .filter((index) => index !== -1);

    assert.equal(clearIndexes.length, 2);
    assert.equal(ledgerIndexes.length, 2);
    assert.equal(clearIndexes[0] > ledgerIndexes[0], true);
    assert.equal(clearIndexes[1] > ledgerIndexes[1], true);
  });

  it("keeps the marker when interruption occurs before ledger insertion", async () => {
    const { calls, connection } = createConnection({
      failOnSql: (sql) =>
        sql.includes("INSERT INTO schema_migrations\n")
          ? new Error("process terminated")
          : null,
    });

    await assert.rejects(() => runnerFor(connection).up(), {
      code: "MIGRATION_FAILED",
    });
    assert.equal(
      calls.some((call) => call.sql.includes("in_progress_version = ?")),
      true,
    );
    assert.equal(
      calls.some((call) => call.sql.includes("in_progress_version = NULL")),
      false,
    );
    assert.equal(
      calls.some((call) => call.sql.includes("SET dirty = 1")),
      true,
    );
    assert.equal(calls.at(-1).sql, "RELEASE_CONNECTION");
  });

  it("detects an abandoned marker, marks DIRTY and blocks a later run", async () => {
    const { calls, connection } = createConnection({
      inProgressVersion: "0001",
      inProgressAt: "2026-12-14 12:00:00.000",
    });

    await assert.rejects(() => runnerFor(connection).up(), {
      code: "INTERRUPTED_MIGRATION",
      message: /marked DIRTY/,
    });
    assert.equal(
      calls.some((call) => call.sql.includes("SET dirty = 1")),
      true,
    );
    assert.equal(
      calls.some((call) => call.sql === "CREATE TABLE a (id INT)"),
      false,
    );
    assert.equal(calls.at(-1).sql, "RELEASE_CONNECTION");
  });

  it("reports an in-progress marker in status", async () => {
    const { connection } = createConnection({ inProgressVersion: "0001" });

    const result = await runnerFor(connection).status();

    assert.equal(result.inProgressVersion, "0001");
  });
});

describe("runner construction", () => {
  it("requires a getConnection function", () => {
    assert.throws(() => createMigrationRunner(), {
      code: "INVALID_RUNNER",
    });
  });

  it("requires explicit migration credentials", () => {
    assert.throws(() => createProductionMigrationRunner({}), {
      code: "MISSING_MIGRATION_CREDENTIALS",
      message: /DB_MIGRATION_USER/,
    });
    assert.throws(
      () =>
        createProductionMigrationRunner({
          migrationUser: "migration_user",
          migrationPassword: null,
        }),
      {
        code: "MISSING_MIGRATION_CREDENTIALS",
        message: /DB_MIGRATION_PASSWORD/,
      },
    );
  });
});
