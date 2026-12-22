import { dbPool } from "../db/pool.js";
import { withTransaction } from "../db/transaction.js";

const allowedSubjectTypes = new Set(["account", "ip"]);
const subjectHashPattern = /^[0-9a-f]{64}$/;
const duplicateKeyCodes = new Set(["ER_DUP_ENTRY"]);
const duplicateKeyErrnos = new Set([1062]);
const transientErrorCodes = new Set([
  "ER_LOCK_DEADLOCK",
  "ER_LOCK_WAIT_TIMEOUT",
]);
const transientErrnos = new Set([1213, 1205]);
const insertAttemptLimit = 5;
const transactionRetryLimit = 3;
const maxBackoffMs = 16;

function hasCode(error, codes, errnos) {
  return Boolean(error) && (codes.has(error.code) || errnos.has(error.errno));
}

function backoffDelay(attempt) {
  return Math.min(2 * 2 ** attempt, maxBackoffMs);
}

function keyOf(subject) {
  return `${subject.subjectType}:${subject.subjectHash}`;
}

function requireSubject(subject) {
  if (
    !subject ||
    !allowedSubjectTypes.has(subject.subjectType) ||
    typeof subject.subjectHash !== "string" ||
    !subjectHashPattern.test(subject.subjectHash)
  ) {
    throw new Error("Throttle subject is invalid.");
  }
  return {
    subjectType: subject.subjectType,
    subjectHash: subject.subjectHash,
  };
}

/** Deterministic ordering keeps multi-subject transactions deadlock-resistant. */
function requireSubjects(subjects) {
  if (!Array.isArray(subjects)) {
    throw new Error("Throttle subjects are required.");
  }
  const unique = new Map();
  for (const subject of subjects) {
    const normalized = requireSubject(subject);
    unique.set(keyOf(normalized), normalized);
  }
  return [...unique.values()].sort((left, right) => {
    if (left.subjectType !== right.subjectType) {
      return left.subjectType < right.subjectType ? -1 : 1;
    }
    return left.subjectHash < right.subjectHash ? -1 : 1;
  });
}

/**
 * mysql2 binds JS Dates in local time unless the pool is UTC-configured, so
 * writes use explicit UTC DATETIME(6) strings and reads cast to CHAR.
 */
function toUtcString(value) {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new Error("Timestamp is invalid.");
  }
  return date.toISOString().replace("T", " ").replace("Z", "");
}

function toUtcStringOrNull(value) {
  return value === null || value === undefined ? null : toUtcString(value);
}

function parseUtc(value) {
  if (value === null || value === undefined) {
    return null;
  }
  const date =
    value instanceof Date
      ? value
      : new Date(`${String(value).replace(" ", "T")}Z`);
  if (Number.isNaN(date.getTime())) {
    throw new Error("UTC timestamp is invalid.");
  }
  return date;
}

function normalizeRow(row) {
  return {
    subjectType: row.subjectType,
    subjectHash: row.subjectHash,
    failedCount: Number(row.failedCount),
    windowStartedAt: parseUtc(row.windowStartedAt),
    lockedUntil: parseUtc(row.lockedUntil),
  };
}

const selectForUpdateSql = `SELECT CAST(failed_count AS UNSIGNED) AS failedCount,
                                   CAST(window_started_at AS CHAR) AS windowStartedAt,
                                   CAST(locked_until AS CHAR) AS lockedUntil
                              FROM auth_login_attempts
                             WHERE subject_type = ?
                               AND subject_hash = ?
                             FOR UPDATE`;

export function createAuthLoginAttemptsRepository({
  config = null,
  options = {},
} = {}) {
  const injectedConnection = options.connection ?? null;
  const sleep =
    options.sleep ??
    ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));

  function transactionOptions() {
    return {
      getConnection: injectedConnection
        ? async () => injectedConnection
        : async () => dbPool.getPool(config).getConnection(),
    };
  }

  async function query(sql, params) {
    if (injectedConnection) {
      const result = await injectedConnection.query(sql, params);
      return Array.isArray(result) ? result[0] : result;
    }
    const [rows] = await dbPool.getPool(config).query(sql, params);
    return rows;
  }

  async function getSubjects({ subjects }) {
    const ordered = requireSubjects(subjects);
    if (ordered.length === 0) {
      return [];
    }
    const placeholders = ordered.map(() => "(?, ?)").join(", ");
    const params = ordered.flatMap((subject) => [
      subject.subjectType,
      subject.subjectHash,
    ]);
    const rows = await query(
      `SELECT subject_type AS subjectType,
              subject_hash AS subjectHash,
              CAST(failed_count AS UNSIGNED) AS failedCount,
              CAST(window_started_at AS CHAR) AS windowStartedAt,
              CAST(locked_until AS CHAR) AS lockedUntil
         FROM auth_login_attempts
        WHERE (subject_type, subject_hash) IN (${placeholders})`,
      params,
    );
    return rows.map(normalizeRow);
  }

  async function incrementOne(connection, subject, policy) {
    const { at, maxFailures, windowMs, lockoutMs } = policy;
    const windowStart = new Date(at.getTime() - windowMs);

    for (let attempt = 0; attempt < insertAttemptLimit; attempt += 1) {
      const [rows] = await connection.query(selectForUpdateSql, [
        subject.subjectType,
        subject.subjectHash,
      ]);
      const row = rows[0];
      const existingWindowStart = row ? parseUtc(row.windowStartedAt) : null;
      const existingLock = row ? parseUtc(row.lockedUntil) : null;

      // An in-flight failure during an active lockout must not mutate state.
      if (existingLock !== null && existingLock > at) {
        return {
          ...subject,
          failedCount: Number(row.failedCount),
          windowStartedAt: existingWindowStart,
          lockedUntil: existingLock,
          locked: true,
        };
      }

      if (!row) {
        const initialLock =
          maxFailures <= 1 ? new Date(at.getTime() + lockoutMs) : null;
        try {
          await connection.query(
            `INSERT INTO auth_login_attempts
               (subject_type, subject_hash, failed_count, window_started_at,
                locked_until, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
            [
              subject.subjectType,
              subject.subjectHash,
              1,
              toUtcString(at),
              toUtcStringOrNull(initialLock),
              toUtcString(at),
              toUtcString(at),
            ],
          );
          return {
            ...subject,
            failedCount: 1,
            windowStartedAt: at,
            lockedUntil: initialLock,
            locked: initialLock !== null,
          };
        } catch (error) {
          // A concurrent first-time insert won the unique key; re-read its row.
          if (!hasCode(error, duplicateKeyCodes, duplicateKeyErrnos)) {
            throw error;
          }
          if (attempt + 1 < insertAttemptLimit) {
            await sleep(backoffDelay(attempt));
          }
          continue;
        }
      }

      const inWindow =
        (existingLock === null || existingLock <= at) &&
        existingWindowStart > windowStart;
      const failedCount = inWindow ? Number(row.failedCount) + 1 : 1;
      const windowStartedAt = inWindow ? existingWindowStart : at;
      const lockedUntil =
        failedCount >= maxFailures ? new Date(at.getTime() + lockoutMs) : null;

      const [result] = await connection.query(
        `UPDATE auth_login_attempts
            SET failed_count = ?, window_started_at = ?, locked_until = ?,
                updated_at = ?
          WHERE subject_type = ?
            AND subject_hash = ?`,
        [
          failedCount,
          toUtcString(windowStartedAt),
          toUtcStringOrNull(lockedUntil),
          toUtcString(at),
          subject.subjectType,
          subject.subjectHash,
        ],
      );
      if (result.affectedRows !== 1) {
        throw new Error("Throttle counter update failed.");
      }
      return {
        ...subject,
        failedCount,
        windowStartedAt,
        lockedUntil,
        locked: lockedUntil !== null && lockedUntil > at,
      };
    }

    throw new Error("Concurrent throttle row insertion could not be resolved.");
  }

  async function recordFailures({
    subjects,
    at,
    maxFailures,
    windowMs,
    lockoutMs,
  }) {
    const ordered = requireSubjects(subjects);
    const atDate = parseUtc(at);
    if (!atDate || !Number.isSafeInteger(maxFailures) || maxFailures < 1) {
      throw new Error("Throttle failure policy is invalid.");
    }
    if (
      !Number.isSafeInteger(windowMs) ||
      windowMs <= 0 ||
      !Number.isSafeInteger(lockoutMs) ||
      lockoutMs <= 0
    ) {
      throw new Error("Throttle window is invalid.");
    }

    const policy = { at: atDate, maxFailures, windowMs, lockoutMs };
    for (let attempt = 0; attempt <= transactionRetryLimit; attempt += 1) {
      try {
        const entries = await withTransaction(
          async (connection) => {
            const results = [];
            for (const subject of ordered) {
              results.push(await incrementOne(connection, subject, policy));
            }
            return results;
          },
          config,
          transactionOptions(),
        );

        const retryAfterSeconds = entries.reduce((maximum, entry) => {
          if (!entry.locked) {
            return maximum;
          }
          const seconds = Math.max(
            1,
            Math.ceil((entry.lockedUntil.getTime() - atDate.getTime()) / 1000),
          );
          return Math.max(maximum, seconds);
        }, 0);
        return {
          subjects: entries,
          locked: retryAfterSeconds > 0,
          retryAfterSeconds,
        };
      } catch (error) {
        // withTransaction has already rolled back and released the connection.
        if (!hasCode(error, transientErrorCodes, transientErrnos)) {
          throw error;
        }
        if (attempt === transactionRetryLimit) {
          break;
        }
        await sleep(backoffDelay(attempt));
      }
    }
    throw new Error("Throttle transaction could not be completed.");
  }

  /**
   * Conditional reset uses the snapshot taken before credential verification,
   * so a failure committed while verification was in flight is preserved.
   */
  async function resetOnSuccess({ subjects, snapshot, at }) {
    const ordered = requireSubjects(subjects);
    if (!Array.isArray(snapshot)) {
      throw new Error("A throttle snapshot is required for reset.");
    }
    const atDate = parseUtc(at);
    const expectedByKey = new Map(
      snapshot.map((entry) => [keyOf(requireSubject(entry)), entry]),
    );

    return withTransaction(
      async (connection) => {
        let resetCount = 0;
        for (const subject of ordered) {
          const expected = expectedByKey.get(keyOf(subject));
          if (!expected) {
            continue;
          }
          const [result] = await connection.query(
            `UPDATE auth_login_attempts
              SET failed_count = 0, window_started_at = ?,
                  locked_until = NULL, updated_at = ?
            WHERE subject_type = ?
              AND subject_hash = ?
              AND failed_count = ?
              AND window_started_at = ?
              AND (locked_until IS NULL OR locked_until <= ?)`,
            [
              toUtcString(atDate),
              toUtcString(atDate),
              subject.subjectType,
              subject.subjectHash,
              Number(expected.failedCount),
              toUtcString(expected.windowStartedAt),
              toUtcString(atDate),
            ],
          );
          if (result.affectedRows === 1) {
            resetCount += 1;
          }
        }
        return resetCount;
      },
      config,
      transactionOptions(),
    );
  }

  return Object.freeze({ getSubjects, recordFailures, resetOnSuccess });
}
