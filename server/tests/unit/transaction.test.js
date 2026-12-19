import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { withTransaction } from "../../src/db/transaction.js";

function createConnection(options = {}) {
  const {
    beginError = null,
    commitError = null,
    rollbackError = null,
  } = options;
  const calls = [];

  return {
    calls,
    connection: {
      async beginTransaction() {
        calls.push("begin");
        if (beginError) {
          throw beginError;
        }
      },
      async commit() {
        calls.push("commit");
        if (commitError) {
          throw commitError;
        }
      },
      async rollback() {
        calls.push("rollback");
        if (rollbackError) {
          throw rollbackError;
        }
      },
      release() {
        calls.push("release");
      },
    },
  };
}

function runner(connection) {
  return { getConnection: async () => connection };
}

describe("withTransaction", () => {
  it("commits and releases after a successful callback", async () => {
    const { calls, connection } = createConnection();

    const result = await withTransaction(
      async (activeConnection) => {
        calls.push("callback");
        assert.equal(activeConnection, connection);
        return "done";
      },
      null,
      runner(connection),
    );

    assert.equal(result, "done");
    assert.deepEqual(calls, ["begin", "callback", "commit", "release"]);
  });

  it("rolls back and releases after a callback failure", async () => {
    const { calls, connection } = createConnection();
    const originalError = new Error("callback failed");

    await assert.rejects(
      () =>
        withTransaction(
          async () => {
            calls.push("callback");
            throw originalError;
          },
          null,
          runner(connection),
        ),
      (error) => error === originalError,
    );

    assert.deepEqual(calls, ["begin", "callback", "rollback", "release"]);
  });

  it("rolls back and releases when commit fails", async () => {
    const commitError = new Error("commit failed");
    const { calls, connection } = createConnection({ commitError });

    await assert.rejects(
      () =>
        withTransaction(
          async () => {
            calls.push("callback");
          },
          null,
          runner(connection),
        ),
      (error) => error === commitError,
    );

    assert.deepEqual(calls, [
      "begin",
      "callback",
      "commit",
      "rollback",
      "release",
    ]);
  });

  it("preserves the original error when rollback also fails", async () => {
    const originalError = new Error("callback failed");
    const { calls, connection } = createConnection({
      rollbackError: new Error("rollback failed"),
    });

    await assert.rejects(
      () =>
        withTransaction(
          async () => {
            throw originalError;
          },
          null,
          runner(connection),
        ),
      (error) => error === originalError,
    );

    assert.deepEqual(calls, ["begin", "rollback", "release"]);
  });

  it("rethrows null and still rolls back and releases", async () => {
    const { calls, connection } = createConnection();
    const thrownValue = null;

    await assert.rejects(
      () =>
        withTransaction(
          async () => {
            calls.push("callback");
            throw thrownValue;
          },
          null,
          runner(connection),
        ),
      (error) => error === null,
    );

    assert.deepEqual(calls, ["begin", "callback", "rollback", "release"]);
  });

  it("releases the connection when begin fails", async () => {
    const beginError = new Error("begin failed");
    const { calls, connection } = createConnection({ beginError });

    await assert.rejects(
      () => withTransaction(async () => {}, null, runner(connection)),
      (error) => error === beginError,
    );

    assert.deepEqual(calls, ["begin", "release"]);
  });
});
