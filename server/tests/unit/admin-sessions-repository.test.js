import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { createAdminSessionsRepository } from "../../src/repositories/admin-sessions.js";

const hashA = "a".repeat(64);
const hashB = "b".repeat(64);
const now = new Date("2026-12-20T10:00:00.000Z");
const cutoff = new Date("2026-12-20T09:30:00.000Z");
const expires = new Date("2026-12-20T22:00:00.000Z");

function createConnection({
  selectRows = [],
  affectedRows = 1,
  insertId = 7,
} = {}) {
  const calls = [];
  const connection = {
    calls,
    async query(sql, params) {
      calls.push({ kind: "query", sql, params });
      const trimmed = sql.trimStart();
      if (trimmed.startsWith("SELECT")) {
        return [selectRows];
      }
      if (trimmed.startsWith("INSERT")) {
        return [{ insertId }];
      }
      return [{ affectedRows }];
    },
    async beginTransaction() {
      calls.push({ kind: "begin" });
    },
    async commit() {
      calls.push({ kind: "commit" });
    },
    async rollback() {
      calls.push({ kind: "rollback" });
    },
    release() {
      calls.push({ kind: "release" });
    },
  };
  return connection;
}

function repositoryFor(connection) {
  return createAdminSessionsRepository({ options: { connection } });
}

describe("admin_sessions repository", () => {
  it("creates pending rows with a hash and no authentication timestamp", async () => {
    const connection = createConnection();
    const repository = repositoryFor(connection);

    const id = await repository.createPending({
      adminId: 3,
      tokenHash: hashA,
      expiresAt: expires,
      lastActivityAt: now,
    });

    assert.equal(id, 7);
    const call = connection.calls[0];
    assert.equal(call.sql.includes("INSERT INTO admin_sessions"), true);
    assert.equal(call.sql.includes("VALUES (?, ?, ?, ?, NULL, NULL)"), true);
    assert.deepEqual(call.params, [
      3,
      hashA,
      "2026-12-20 22:00:00.000",
      "2026-12-20 10:00:00.000",
    ]);
  });

  it("looks up a pending row by its stored hash", async () => {
    const row = {
      id: 1,
      adminId: 3,
      tokenHash: hashA,
      totpVerifiedAt: null,
    };
    const connection = createConnection({ selectRows: [row] });
    const repository = repositoryFor(connection);

    assert.deepEqual(await repository.findByTokenHash(hashA), row);
    assert.deepEqual(connection.calls[0].params, [hashA]);
  });

  it("only returns sessions that are verified, unrevoked and within both limits", async () => {
    const row = { id: 1, adminId: 3, tokenHash: hashA, totpVerifiedAt: now };
    const connection = createConnection({ selectRows: [row] });
    const repository = repositoryFor(connection);

    const result = await repository.findActiveSessionByHash({
      tokenHash: hashA,
      nowAt: now,
      inactivityCutoff: cutoff,
    });

    assert.deepEqual(result, row);
    const { sql, params } = connection.calls[0];
    for (const fragment of [
      "INNER JOIN admins a ON a.id = s.admin_id",
      "a.is_active = 1",
      "a.deactivated_at IS NULL",
      "revoked_at IS NULL",
      "totp_verified_at IS NOT NULL",
      "expires_at > ?",
      "last_activity_at >= ?",
    ]) {
      assert.equal(sql.includes(fragment), true, `missing ${fragment}`);
    }
    assert.deepEqual(params, [
      hashA,
      "2026-12-20 10:00:00.000",
      "2026-12-20 09:30:00.000",
    ]);
  });

  it("returns null when no active session row matches", async () => {
    const repository = repositoryFor(createConnection());

    assert.equal(
      await repository.findActiveSessionByHash({
        tokenHash: hashA,
        nowAt: now,
        inactivityCutoff: cutoff,
      }),
      null,
    );
  });

  it("conditionally touches activity without extending absolute expiry", async () => {
    const connection = createConnection();
    const repository = repositoryFor(connection);

    const touched = await repository.touchActivity({
      id: 9,
      tokenHash: hashA,
      at: now,
      nowAt: now,
      inactivityCutoff: cutoff,
    });

    assert.equal(touched, true);
    const { sql, params } = connection.calls[0];
    assert.equal(
      sql.includes("SET last_activity_at = GREATEST(last_activity_at, ?)"),
      true,
    );
    assert.equal(sql.includes("expires_at ="), false);
    for (const fragment of [
      "INNER JOIN admins a ON a.id = s.admin_id",
      "a.is_active = 1",
      "a.deactivated_at IS NULL",
      "session_token_hash = ?",
      "revoked_at IS NULL",
      "totp_verified_at IS NOT NULL",
      "expires_at > ?",
      "last_activity_at >= ?",
    ]) {
      assert.equal(sql.includes(fragment), true, `missing ${fragment}`);
    }
    assert.deepEqual(params, [
      "2026-12-20 10:00:00.000",
      9,
      hashA,
      "2026-12-20 10:00:00.000",
      "2026-12-20 09:30:00.000",
    ]);
  });

  it("reports a failed conditional touch without changing state", async () => {
    const repository = repositoryFor(createConnection({ affectedRows: 0 }));

    assert.equal(
      await repository.touchActivity({
        id: 9,
        tokenHash: hashA,
        at: now,
        nowAt: now,
        inactivityCutoff: cutoff,
      }),
      false,
    );
  });

  it("keeps the newer timestamp when overlapping activity updates race", async () => {
    const stored = {
      lastActivityAt: new Date("2026-12-20T09:00:00.000Z"),
      expiresAt: expires,
    };
    const calls = [];
    const connection = {
      calls,
      async query(sql, params) {
        calls.push({ sql, params });
        assert.equal(
          sql.includes("SET last_activity_at = GREATEST(last_activity_at, ?)"),
          true,
        );
        for (const fragment of [
          "INNER JOIN admins a ON a.id = s.admin_id",
          "a.is_active = 1",
          "a.deactivated_at IS NULL",
          "session_token_hash = ?",
          "revoked_at IS NULL",
          "totp_verified_at IS NOT NULL",
          "expires_at > ?",
          "last_activity_at >= ?",
        ]) {
          assert.equal(sql.includes(fragment), true, `missing ${fragment}`);
        }
        const supplied = new Date(String(params[0]).replace(" ", "T") + "Z");
        stored.lastActivityAt = new Date(
          Math.max(stored.lastActivityAt.getTime(), supplied.getTime()),
        );
        return [{ affectedRows: 1 }];
      },
    };
    const repository = repositoryFor(connection);

    // Newer request first, then an older request that overlaps in time.
    assert.equal(
      await repository.touchActivity({
        id: 9,
        tokenHash: hashA,
        at: now,
        nowAt: now,
        inactivityCutoff: cutoff,
      }),
      true,
    );
    assert.equal(
      await repository.touchActivity({
        id: 9,
        tokenHash: hashA,
        at: new Date("2026-12-20T09:15:00.000Z"),
        nowAt: now,
        inactivityCutoff: cutoff,
      }),
      true,
    );

    assert.equal(stored.lastActivityAt.getTime(), now.getTime());
    assert.equal(stored.expiresAt.getTime(), expires.getTime());
  });

  it("consumes a pending challenge in one transaction", async () => {
    const connection = createConnection();
    const repository = repositoryFor(connection);

    const consumed = await repository.consumeChallengeAndAuthenticate({
      challengeHash: hashA,
      sessionHash: hashB,
      adminId: 3,
      totpVerifiedAt: now,
      lastActivityAt: now,
      expiresAt: expires,
      nowAt: now,
    });

    assert.equal(consumed, true);
    assert.deepEqual(
      connection.calls.map((call) => call.kind),
      ["begin", "query", "commit", "release"],
    );
    const { sql, params } = connection.calls[1];
    assert.equal(
      sql.includes("INNER JOIN admins a ON a.id = s.admin_id"),
      true,
    );
    assert.equal(sql.includes("a.is_active = 1"), true);
    assert.equal(sql.includes("a.deactivated_at IS NULL"), true);
    assert.equal(sql.includes("totp_verified_at IS NULL"), true);
    assert.equal(sql.includes("revoked_at IS NULL"), true);
    assert.equal(sql.includes("expires_at > ?"), true);
    assert.equal(params[0], hashB);
    assert.equal(params[4], hashA);
    assert.equal(params[5], 3);
  });

  it("does not authenticate a replayed or expired challenge", async () => {
    const connection = createConnection({ affectedRows: 0 });
    const repository = repositoryFor(connection);

    const consumed = await repository.consumeChallengeAndAuthenticate({
      challengeHash: hashA,
      sessionHash: hashB,
      adminId: 3,
      totpVerifiedAt: now,
      lastActivityAt: now,
      expiresAt: expires,
      nowAt: now,
    });

    assert.equal(consumed, false);
    assert.equal(
      connection.calls.some((call) => call.kind === "rollback"),
      false,
    );
  });

  it("rotates inside a transaction without touching absolute expiry", async () => {
    const connection = createConnection();
    const repository = repositoryFor(connection);

    const rotated = await repository.rotate({
      id: 9,
      oldHash: hashA,
      newHash: hashB,
      at: now,
      nowAt: now,
    });

    assert.equal(rotated, true);
    assert.deepEqual(
      connection.calls.map((call) => call.kind),
      ["begin", "query", "commit", "release"],
    );
    const { sql, params } = connection.calls[1];
    assert.equal(
      sql.includes("session_token_hash = ?, last_activity_at = ?"),
      true,
    );
    assert.equal(sql.includes("expires_at ="), false);
    assert.equal(
      sql.includes("INNER JOIN admins a ON a.id = s.admin_id"),
      true,
    );
    assert.equal(sql.includes("a.is_active = 1"), true);
    assert.equal(sql.includes("a.deactivated_at IS NULL"), true);
    assert.equal(sql.includes("totp_verified_at IS NOT NULL"), true);
    assert.deepEqual(params, [
      hashB,
      "2026-12-20 10:00:00.000",
      9,
      hashA,
      "2026-12-20 10:00:00.000",
    ]);
  });

  it("revokes conditionally and never rewrites an existing revocation", async () => {
    const connection = createConnection();
    const repository = repositoryFor(connection);

    assert.equal(await repository.revoke({ id: 9, at: now }), true);
    assert.equal(connection.calls[0].sql.includes("revoked_at IS NULL"), true);
    assert.deepEqual(connection.calls[0].params, [
      "2026-12-20 10:00:00.000",
      9,
    ]);

    const allConnection = createConnection({ affectedRows: 2 });
    const allRepository = repositoryFor(allConnection);
    assert.equal(
      await allRepository.revokeAllForAdmin({ adminId: 3, at: now }),
      2,
    );
    assert.equal(
      allConnection.calls[0].sql.includes("revoked_at IS NULL"),
      true,
    );
  });

  it("rejects non-hash token values before reaching SQL", async () => {
    const repository = repositoryFor(createConnection());

    await assert.rejects(() => repository.findByTokenHash("plaintext"));
    await assert.rejects(() =>
      repository.touchActivity({
        id: 1,
        tokenHash: "plaintext",
        at: now,
        nowAt: now,
        inactivityCutoff: cutoff,
      }),
    );
    await assert.rejects(() =>
      repository.revokeInactiveByTokenHash({ tokenHash: "plaintext", at: now }),
    );
  });

  it("lazily revokes only live verified sessions of inactive administrators", async () => {
    const connection = createConnection();
    const repository = repositoryFor(connection);

    const revoked = await repository.revokeInactiveByTokenHash({
      tokenHash: hashA,
      at: now,
    });

    assert.equal(revoked, true);
    const { sql, params } = connection.calls[0];
    for (const fragment of [
      "INNER JOIN admins a ON a.id = s.admin_id",
      "SET revoked_at = ?",
      "WHERE session_token_hash = ?",
      "s.revoked_at IS NULL",
      "s.totp_verified_at IS NOT NULL",
      "s.expires_at > ?",
      "(a.is_active = 0 OR a.deactivated_at IS NOT NULL)",
    ]) {
      assert.equal(sql.includes(fragment), true, `missing ${fragment}`);
    }
    assert.deepEqual(params, [
      "2026-12-20 10:00:00.000",
      hashA,
      "2026-12-20 10:00:00.000",
    ]);

    const inactiveConnection = createConnection({ affectedRows: 0 });
    assert.equal(
      await repositoryFor(inactiveConnection).revokeInactiveByTokenHash({
        tokenHash: hashA,
        at: now,
      }),
      false,
    );
  });

  it("fails closed for inactive or deactivated administrators across guarded statements", async () => {
    const empty = createConnection();
    assert.equal(
      await repositoryFor(empty).findActiveSessionByHash({
        tokenHash: hashA,
        nowAt: now,
        inactivityCutoff: cutoff,
      }),
      null,
    );

    const zeroRows = createConnection({ affectedRows: 0 });
    const repository = repositoryFor(zeroRows);
    assert.equal(
      await repository.touchActivity({
        id: 9,
        tokenHash: hashA,
        at: now,
        nowAt: now,
        inactivityCutoff: cutoff,
      }),
      false,
    );
    assert.equal(
      await repository.consumeChallengeAndAuthenticate({
        challengeHash: hashA,
        sessionHash: hashB,
        adminId: 3,
        totpVerifiedAt: now,
        lastActivityAt: now,
        expiresAt: expires,
        nowAt: now,
      }),
      false,
    );
    assert.equal(
      await repository.rotate({
        id: 9,
        oldHash: hashA,
        newHash: hashB,
        at: now,
        nowAt: now,
      }),
      false,
    );
    assert.equal(
      zeroRows.calls.some((call) => call.kind === "rollback"),
      false,
    );
    assert.equal(
      zeroRows.calls.filter((call) => call.kind === "commit").length,
      2,
    );
  });
});
