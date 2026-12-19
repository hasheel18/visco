import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readdir } from "node:fs/promises";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import {
  discoverMigrations,
  extractCreatedTables,
  loadMigrations,
  splitStatements,
} from "../../src/db/migrations.js";

const migrationsDirectory = fileURLToPath(
  new URL("../../../database/migrations/", import.meta.url),
);

function findMigration(migrations, version) {
  const migration = migrations.find((item) => item.version === version);
  assert.ok(migration, `migration ${version} is missing`);
  return migration;
}

describe("authentication migration files", () => {
  it("discovers migrations in order and has no down migration", async () => {
    const fileNames = (await readdir(migrationsDirectory)).filter((name) =>
      name.endsWith(".sql"),
    );
    const discovered = discoverMigrations(fileNames);

    assert.deepEqual(
      discovered.map((migration) => migration.version),
      ["0001", "0002", "0003"],
    );
    assert.deepEqual(
      discovered.map((migration) => migration.upFileName),
      [
        "0001_initial_business_schema.up.sql",
        "0002_auth_session_totp_verified.up.sql",
        "0003_auth_login_attempts.up.sql",
      ],
    );
    assert.equal(
      discovered.every((migration) => migration.downFileName === null),
      true,
    );
  });

  it("loads SQL with unique SHA-256 checksums", async () => {
    const migrations = await loadMigrations();
    const checksums = migrations.map((migration) => migration.checksum);

    assert.equal(new Set(checksums).size, checksums.length);
    for (const migration of migrations) {
      assert.match(migration.checksum, /^[0-9a-f]{64}$/);
      assert.equal(
        migration.checksum,
        createHash("sha256").update(migration.upSql).digest("hex"),
      );
    }
  });

  it("adds totp_verified_at after last_activity_at", async () => {
    const migrations = await loadMigrations();
    const migration = findMigration(migrations, "0002");
    const statements = splitStatements(migration.upSql);

    assert.equal(statements.length, 1);
    assert.equal(
      migration.upSql
        .replace(/\s+/g, " ")
        .includes(
          "ALTER TABLE admin_sessions ADD COLUMN totp_verified_at DATETIME(6) NULL AFTER last_activity_at;",
        ),
      true,
    );
  });

  it("defines the approved auth_login_attempts schema", async () => {
    const migrations = await loadMigrations();
    const migration = findMigration(migrations, "0003");
    const requiredFragments = [
      "CREATE TABLE auth_login_attempts (",
      "subject_type VARCHAR(16) NOT NULL",
      "subject_hash CHAR(64) NOT NULL",
      "failed_count INT UNSIGNED NOT NULL DEFAULT 0",
      "window_started_at DATETIME(6) NOT NULL",
      "locked_until DATETIME(6) NULL",
      "created_at DATETIME(6) NOT NULL DEFAULT (UTC_TIMESTAMP(6))",
      "updated_at DATETIME(6) NOT NULL DEFAULT (UTC_TIMESTAMP(6))",
      "UNIQUE KEY uq_auth_login_attempts_subject (subject_type, subject_hash)",
      "KEY idx_auth_login_attempts_locked_until (locked_until)",
      "CHECK (subject_type IN ('account', 'ip'))",
      "CHECK (failed_count >= 0)",
      "ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci",
    ];

    for (const fragment of requiredFragments) {
      assert.equal(
        migration.upSql.includes(fragment),
        true,
        `missing schema fragment: ${fragment}`,
      );
    }
    assert.deepEqual(extractCreatedTables(migration.upSql), [
      "auth_login_attempts",
    ]);
  });
});
