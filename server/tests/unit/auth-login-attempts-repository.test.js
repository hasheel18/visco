import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { createAuthLoginAttemptsRepository } from "../../src/repositories/auth-login-attempts.js";

const accountHash = "a".repeat(64);
const ipHash = "b".repeat(64);
const now = new Date("2026-12-20T10:00:00.000Z");
const windowStart = new Date("2026-12-20T09:46:00.000Z");
const utcNow = "2026-12-20 10:00:00.000";
const utcWindowStart = "2026-12-20 09:46:00.000";
const policy = {
  at: now,
  maxFailures: 5,
  windowMs: 15 * 60 * 1000,
  lockoutMs: 15 * 60 * 1000,
};
const subjects = [
  { subjectType: "account", subjectHash: accountHash },
  { subjectType: "ip", subjectHash: ipHash },
];

function createConnection({ onQuery } = {}) {
  const calls = [];
  const connection = {
    calls,
    async query(sql, params) {
      calls.push({ sql, params });
      if (onQuery) {
        const rows = onQuery(sql, params, calls.length);
        if (rows !== undefined) {
          return Array.isArray(rows) ? [rows, []] : [rows];
        }
      }
      const trimmed = sql.trimStart();
      if (trimmed.startsWith("SELECT")) {
        return [[], []];
      }
      return [{ affectedRows: 1 }, []];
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

function repositoryFor(connection, sleepDelays = []) {
  return createAuthLoginAttemptsRepository({
    options: {
      connection,
      sleep: async (ms) => {
        sleepDelays.push(ms);
      },
    },
  });
}

describe("auth_login_attempts repository", () => {
  it("reads subjects with a parameterized row-constructor IN and UTC dates", async () => {
    const row = {
      subjectType: "account",
      subjectHash: accountHash,
      failedCount: "2",
      windowStartedAt: utcWindowStart,
      lockedUntil: null,
    };
    const connection = createConnection({ onQuery: () => [row] });

    const [result] = await repositoryFor(connection).getSubjects({
      subjects,
    });

    assert.deepEqual(result, {
      subjectType: "account",
      subjectHash: accountHash,
      failedCount: 2,
      windowStartedAt: windowStart,
      lockedUntil: null,
    });
    const { sql, params } = connection.calls[0];
    assert.equal(
      sql.includes("(subject_type, subject_hash) IN ((?, ?), (?, ?))"),
      true,
    );
    assert.deepEqual(params, ["account", accountHash, "ip", ipHash]);
  });

  it("inserts the first failure with UTC-bound timestamps inside a transaction", async () => {
    const connection = createConnection();
    const result = await repositoryFor(connection).recordFailures({
      subjects: [subjects[0]],
      ...policy,
    });

    assert.equal(result.locked, false);
    assert.equal(result.retryAfterSeconds, 0);
    assert.equal(result.subjects[0].failedCount, 1);
    assert.deepEqual(
      connection.calls.map(
        (call) => call.kind ?? call.sql.trimStart().split(" ")[0],
      ),
      ["begin", "SELECT", "INSERT", "commit", "release"],
    );
    const insert = connection.calls.find((call) =>
      call.sql?.includes("INSERT INTO auth_login_attempts"),
    );
    assert.equal(insert.sql.includes("?"), true);
    assert.deepEqual(insert.params, [
      "account",
      accountHash,
      1,
      utcNow,
      null,
      utcNow,
      utcNow,
    ]);
    assert.equal(insert.sql.includes("FOR UPDATE"), false);
  });

  it("increments within the window and locks on the fifth failure", async () => {
    const existing = {
      failedCount: "4",
      windowStartedAt: utcWindowStart,
      lockedUntil: null,
    };
    const connection = createConnection({
      onQuery: (sql) => (sql.includes("SELECT") ? [existing] : undefined),
    });

    const result = await repositoryFor(connection).recordFailures({
      subjects: [subjects[0]],
      ...policy,
    });

    assert.equal(result.subjects[0].failedCount, 5);
    assert.equal(
      result.subjects[0].windowStartedAt.getTime(),
      windowStart.getTime(),
    );
    assert.equal(result.subjects[0].locked, true);
    assert.equal(result.locked, true);
    assert.equal(result.retryAfterSeconds, 900);
    const update = connection.calls.find((call) =>
      call.sql?.includes("UPDATE auth_login_attempts"),
    );
    assert.deepEqual(update.params, [
      5,
      utcWindowStart,
      "2026-12-20 10:15:00.000",
      utcNow,
      "account",
      accountHash,
    ]);
  });

  it("does not extend an existing lockout or revive an expired window", async () => {
    const locked = createConnection({
      onQuery: (sql) =>
        sql.includes("SELECT")
          ? [
              {
                failedCount: "5",
                windowStartedAt: utcWindowStart,
                lockedUntil: "2026-12-20 10:10:00.000",
              },
            ]
          : undefined,
    });
    const lockedResult = await repositoryFor(locked).recordFailures({
      subjects: [subjects[0]],
      ...policy,
    });
    assert.equal(
      lockedResult.subjects[0].lockedUntil.toISOString(),
      "2026-12-20T10:10:00.000Z",
    );
    assert.equal(lockedResult.retryAfterSeconds, 600);

    const expired = createConnection({
      onQuery: (sql) =>
        sql.includes("SELECT")
          ? [
              {
                failedCount: "9",
                windowStartedAt: "2026-12-20 09:00:00.000",
                lockedUntil: "2026-12-20 09:15:00.000",
              },
            ]
          : undefined,
    });
    const expiredResult = await repositoryFor(expired).recordFailures({
      subjects: [subjects[0]],
      ...policy,
    });
    assert.equal(expiredResult.subjects[0].failedCount, 1);
    assert.equal(
      expiredResult.subjects[0].windowStartedAt.getTime(),
      now.getTime(),
    );
    assert.equal(expiredResult.subjects[0].lockedUntil, null);
    assert.equal(expiredResult.locked, false);
  });

  it("resolves a duplicate-key race on first insert without skipping the threshold", async () => {
    let insertAttempts = 0;
    const connection = createConnection({
      onQuery(sql) {
        if (sql.includes("FOR UPDATE")) {
          if (insertAttempts === 0) {
            return [];
          }
          return [
            {
              failedCount: "1",
              windowStartedAt: utcNow,
              lockedUntil: null,
            },
          ];
        }
        if (sql.includes("INSERT INTO")) {
          insertAttempts += 1;
          const error = new Error("Duplicate entry");
          error.code = "ER_DUP_ENTRY";
          error.errno = 1062;
          throw error;
        }
        return undefined;
      },
    });

    const result = await repositoryFor(connection).recordFailures({
      subjects: [subjects[0]],
      ...policy,
    });

    assert.equal(insertAttempts, 1);
    assert.equal(result.subjects[0].failedCount, 2);
    assert.equal(result.locked, false);
    const selects = connection.calls.filter((call) =>
      call.sql?.includes("FOR UPDATE"),
    );
    assert.equal(selects.length, 2);
  });

  it("rolls back and retries once on a deadlock", async () => {
    let transactions = 0;
    const connection = createConnection({
      onQuery(sql) {
        if (sql.includes("INSERT INTO") && transactions === 1) {
          const error = new Error("Deadlock found");
          error.code = "ER_LOCK_DEADLOCK";
          error.errno = 1213;
          throw error;
        }
        return undefined;
      },
    });
    const originalBegin = connection.beginTransaction.bind(connection);
    connection.beginTransaction = async () => {
      transactions += 1;
      await originalBegin();
    };

    const result = await repositoryFor(connection).recordFailures({
      subjects: [subjects[0]],
      ...policy,
    });

    assert.equal(transactions, 2);
    assert.equal(result.subjects[0].failedCount, 1);
    assert.equal(
      connection.calls.some((call) => call.kind === "rollback"),
      true,
    );
    assert.equal(
      connection.calls.filter((call) => call.kind === "commit").length,
      1,
    );
  });

  it("preserves locked-row counter and window without an UPDATE during lockout", async () => {
    const lockedRow = {
      failedCount: "5",
      windowStartedAt: utcWindowStart,
      lockedUntil: "2026-12-20 10:10:00.000",
    };
    const connection = createConnection({
      onQuery: (sql) => (sql.includes("FOR UPDATE") ? [lockedRow] : undefined),
    });

    const result = await repositoryFor(connection).recordFailures({
      subjects: [subjects[0]],
      ...policy,
    });

    assert.equal(result.subjects[0].failedCount, 5);
    assert.equal(
      result.subjects[0].windowStartedAt.getTime(),
      windowStart.getTime(),
    );
    assert.equal(
      result.subjects[0].lockedUntil.toISOString(),
      "2026-12-20T10:10:00.000Z",
    );
    assert.equal(result.subjects[0].locked, true);
    assert.equal(result.locked, true);
    assert.equal(result.retryAfterSeconds, 600);
    assert.equal(
      connection.calls.some((call) =>
        call.sql?.includes("UPDATE auth_login_attempts"),
      ),
      false,
    );
    assert.equal(
      connection.calls.some((call) => call.sql?.includes("INSERT INTO")),
      false,
    );
  });

  it("retries a lock-wait timeout with bounded backoff after rollback", async () => {
    let attempts = 0;
    const connection = createConnection({
      onQuery(sql) {
        if (sql.includes("SELECT") && attempts === 1) {
          const error = new Error("Lock wait timeout exceeded");
          error.code = "ER_LOCK_WAIT_TIMEOUT";
          error.errno = 1205;
          throw error;
        }
        return undefined;
      },
    });
    const originalBegin = connection.beginTransaction.bind(connection);
    connection.beginTransaction = async () => {
      attempts += 1;
      await originalBegin();
    };
    const delays = [];

    const result = await repositoryFor(connection, delays).recordFailures({
      subjects: [subjects[0]],
      ...policy,
    });

    assert.equal(attempts, 2);
    assert.equal(result.subjects[0].failedCount, 1);
    assert.deepEqual(delays, [2]);
    assert.equal(
      connection.calls.some((call) => call.kind === "rollback"),
      true,
    );
    assert.equal(
      connection.calls.filter((call) => call.kind === "release").length,
      2,
    );
  });

  it("fails closed after bounded lock-wait timeout retries with complete rollbacks", async () => {
    let attempts = 0;
    const connection = createConnection({
      onQuery(sql) {
        if (sql.includes("SELECT")) {
          const error = new Error("Lock wait timeout exceeded");
          error.code = "ER_LOCK_WAIT_TIMEOUT";
          error.errno = 1205;
          throw error;
        }
        return undefined;
      },
    });
    const originalBegin = connection.beginTransaction.bind(connection);
    connection.beginTransaction = async () => {
      attempts += 1;
      await originalBegin();
    };
    const delays = [];

    await assert.rejects(
      () =>
        repositoryFor(connection, delays).recordFailures({
          subjects: [subjects[0]],
          ...policy,
        }),
      /Throttle transaction could not be completed/,
    );

    assert.equal(attempts, 4);
    assert.equal(
      connection.calls.filter((call) => call.kind === "rollback").length,
      4,
    );
    assert.equal(
      connection.calls.filter((call) => call.kind === "release").length,
      4,
    );
    assert.equal(delays.length, 3);
    assert.deepEqual(delays, [2, 4, 8]);
    assert.equal(
      delays.every((ms) => ms <= 16),
      true,
    );
  });

  it("fails closed after bounded duplicate-key retries without partial commits", async () => {
    let selects = 0;
    let inserts = 0;
    const connection = createConnection({
      onQuery(sql) {
        if (sql.includes("FOR UPDATE")) {
          selects += 1;
          return [];
        }
        if (sql.includes("INSERT INTO")) {
          inserts += 1;
          const error = new Error("Duplicate entry");
          error.code = "ER_DUP_ENTRY";
          error.errno = 1062;
          throw error;
        }
        return undefined;
      },
    });
    const delays = [];

    await assert.rejects(
      () =>
        repositoryFor(connection, delays).recordFailures({
          subjects: [subjects[0]],
          ...policy,
        }),
      /Concurrent throttle row insertion could not be resolved/,
    );

    assert.equal(selects, 5);
    assert.equal(inserts, 5);
    assert.deepEqual(delays, [2, 4, 8, 16]);
    assert.equal(
      connection.calls.filter((call) => call.kind === "rollback").length,
      1,
    );
    assert.equal(
      connection.calls.filter((call) => call.kind === "commit").length,
      0,
    );
  });

  it("does not retry unrelated database errors", async () => {
    let attempts = 0;
    const connection = createConnection({
      onQuery(sql) {
        if (sql.includes("SELECT")) {
          const error = new Error("Access denied");
          error.code = "ER_ACCESS_DENIED_ERROR";
          error.errno = 1045;
          throw error;
        }
        return undefined;
      },
    });
    const originalBegin = connection.beginTransaction.bind(connection);
    connection.beginTransaction = async () => {
      attempts += 1;
      await originalBegin();
    };
    const delays = [];

    await assert.rejects(
      () =>
        repositoryFor(connection, delays).recordFailures({
          subjects: [subjects[0]],
          ...policy,
        }),
      /Access denied/,
    );

    assert.equal(attempts, 1);
    assert.equal(
      connection.calls.filter((call) => call.kind === "rollback").length,
      1,
    );
    assert.deepEqual(delays, []);
  });

  it("locks subjects in deterministic account-then-ip order", async () => {
    const reversed = [subjects[1], subjects[0]];
    const connection = createConnection();

    await repositoryFor(connection).recordFailures({
      subjects: reversed,
      ...policy,
    });

    const inserts = connection.calls.filter((call) =>
      call.sql?.includes("INSERT INTO"),
    );
    assert.equal(inserts.length, 2);
    assert.deepEqual(
      inserts.map((call) => call.params[0]),
      ["account", "ip"],
    );
  });

  it("resets only counters matching the pre-verification snapshot", async () => {
    const connection = createConnection();
    const snapshot = [
      {
        ...subjects[0],
        failedCount: 2,
        windowStartedAt: windowStart,
        lockedUntil: null,
      },
    ];

    const resetCount = await repositoryFor(connection).resetOnSuccess({
      subjects,
      snapshot,
      at: now,
    });

    assert.equal(resetCount, 1);
    const updates = connection.calls.filter((call) =>
      call.sql?.includes("UPDATE auth_login_attempts"),
    );
    assert.equal(updates.length, 1);
    assert.equal(updates[0].sql.includes("failed_count = ?"), true);
    assert.equal(updates[0].sql.includes("AND failed_count = ?"), true);
    assert.equal(updates[0].sql.includes("AND window_started_at = ?"), true);
    assert.equal(
      updates[0].sql.includes("locked_until IS NULL OR locked_until <= ?"),
      true,
    );
    assert.deepEqual(updates[0].params, [
      utcNow,
      utcNow,
      "account",
      accountHash,
      2,
      utcWindowStart,
      utcNow,
    ]);
  });

  it("preserves newer concurrent failures when the snapshot is stale", async () => {
    const connection = createConnection({
      onQuery: (sql) =>
        sql.includes("UPDATE") ? [{ affectedRows: 0 }] : undefined,
    });
    const snapshot = [
      {
        ...subjects[0],
        failedCount: 2,
        windowStartedAt: windowStart,
        lockedUntil: null,
      },
    ];

    assert.equal(
      await repositoryFor(connection).resetOnSuccess({
        subjects,
        snapshot,
        at: now,
      }),
      0,
    );
  });

  it("rejects invalid subject types, hashes and missing snapshots", async () => {
    const connection = createConnection();
    const repository = repositoryFor(connection);

    await assert.rejects(() =>
      repository.getSubjects({
        subjects: [{ subjectType: "device", subjectHash: accountHash }],
      }),
    );
    await assert.rejects(() =>
      repository.recordFailures({
        subjects: [subjects[0]],
        ...policy,
        maxFailures: 0,
      }),
    );
    await assert.rejects(() =>
      repository.resetOnSuccess({ subjects, snapshot: null, at: now }),
    );
    assert.equal(connection.calls.length, 0);
  });
});
