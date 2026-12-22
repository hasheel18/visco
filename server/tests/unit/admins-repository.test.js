import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { createAdminsRepository } from "../../src/repositories/admins.js";

function createConnection({ selectRows = [] } = {}) {
  const calls = [];
  const connection = {
    calls,
    async query(sql, params) {
      calls.push({ sql, params });
      return [selectRows];
    },
  };
  return connection;
}

function repositoryFor(connection) {
  return createAdminsRepository({ options: { connection } });
}

describe("admins repository", () => {
  it("finds an active admin by normalized email with parameterized SQL", async () => {
    const row = {
      id: 7,
      email: "admin@example.test",
      display_name: "Admin",
      password_hash: "argon2id-hash",
      totp_secret_encrypted: null,
      totp_enrolled_at: null,
      is_active: 1,
    };
    const connection = createConnection({ selectRows: [row] });

    assert.deepEqual(
      await repositoryFor(connection).findActiveByEmail("admin@example.test"),
      row,
    );
    const { sql, params } = connection.calls[0];
    assert.equal(sql.includes("FROM admins"), true);
    assert.equal(sql.includes("WHERE email = ?"), true);
    assert.equal(sql.includes("is_active = 1"), true);
    assert.equal(sql.includes("deactivated_at IS NULL"), true);
    assert.deepEqual(params, ["admin@example.test"]);
  });

  it("returns null for an unknown or inactive admin", async () => {
    const connection = createConnection({ selectRows: [] });
    const repository = repositoryFor(connection);

    assert.equal(
      await repository.findActiveByEmail("missing@example.test"),
      null,
    );
    assert.equal(await repository.findActiveById(99), null);
  });

  it("finds an active admin by id with a bound identifier", async () => {
    const row = { id: 3, email: "owner@example.test", is_active: 1 };
    const connection = createConnection({ selectRows: [row] });

    assert.deepEqual(await repositoryFor(connection).findActiveById(3), row);
    const { sql, params } = connection.calls[0];
    assert.equal(sql.includes("WHERE id = ?"), true);
    assert.equal(sql.includes("is_active = 1"), true);
    assert.deepEqual(params, [3]);
  });

  it("rejects invalid identifiers before querying", async () => {
    const connection = createConnection();
    const repository = repositoryFor(connection);

    await assert.rejects(() => repository.findActiveByEmail(""));
    await assert.rejects(() => repository.findActiveByEmail(null));
    await assert.rejects(() => repository.findActiveByEmail("x".repeat(256)));
    await assert.rejects(() => repository.findActiveById(0));
    await assert.rejects(() => repository.findActiveById(1.5));
    assert.equal(connection.calls.length, 0);
  });

  it("never selects password or TOTP values as plaintext literals", async () => {
    const connection = createConnection();
    await repositoryFor(connection).findActiveByEmail("admin@example.test");

    assert.equal(connection.calls[0].sql.includes("password_hash"), true);
    assert.deepEqual(connection.calls[0].params, ["admin@example.test"]);
  });
});
