import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  accountIdentifier,
  canonicalIp,
  ipIdentifier,
} from "../../src/security/identifiers.js";
import { hashToken } from "../../src/security/tokens.js";
import {
  LOCKOUT_MS,
  MAX_FAILED_ATTEMPTS,
  ThrottleError,
  WINDOW_MS,
  createAuthThrottle,
} from "../../src/services/auth-throttle.js";

const throttleKey = Buffer.alloc(32, 11);
const security = { throttleKey };
const email = "Owner@Example.Test";
const normalizedEmail = "owner@example.test";
const ip = "192.0.2.10";
const challenge = "eyJ2IjoxfQ.signature";
const now = new Date("2026-12-20T10:00:00.000Z");

function keyOf(subject) {
  return `${subject.subjectType}:${subject.subjectHash}`;
}

function createFakeRepository() {
  const rows = new Map();
  return {
    rows,
    async getSubjects({ subjects }) {
      return subjects
        .map((subject) => rows.get(keyOf(subject)))
        .filter(Boolean)
        .map((row) => ({ ...row }));
    },
    async recordFailures({ subjects, at, maxFailures, windowMs, lockoutMs }) {
      const windowStart = new Date(at.getTime() - windowMs);
      const results = subjects.map((subject) => {
        const key = keyOf(subject);
        const row = rows.get(key);
        const expired =
          !row ||
          (row.lockedUntil !== null && row.lockedUntil <= at) ||
          row.windowStartedAt <= windowStart;
        const failedCount = expired ? 1 : row.failedCount + 1;
        const windowStartedAt = expired ? at : row.windowStartedAt;
        let lockedUntil = null;
        if (!expired && row.lockedUntil !== null && row.lockedUntil > at) {
          lockedUntil = row.lockedUntil;
        } else if (failedCount >= maxFailures) {
          lockedUntil = new Date(at.getTime() + lockoutMs);
        }
        const next = {
          ...subject,
          failedCount,
          windowStartedAt,
          lockedUntil,
        };
        rows.set(key, next);
        return {
          ...next,
          locked: lockedUntil !== null && lockedUntil > at,
        };
      });
      const retryAfterSeconds = results.reduce((maximum, entry) => {
        if (!entry.locked) {
          return maximum;
        }
        return Math.max(
          maximum,
          Math.ceil((entry.lockedUntil.getTime() - at.getTime()) / 1000),
        );
      }, 0);
      return {
        subjects: results,
        locked: retryAfterSeconds > 0,
        retryAfterSeconds,
      };
    },
    async resetOnSuccess({ subjects, snapshot, at }) {
      const expected = new Map(snapshot.map((row) => [keyOf(row), row]));
      let count = 0;
      for (const subject of subjects) {
        const row = rows.get(keyOf(subject));
        const previous = expected.get(keyOf(subject));
        if (
          row &&
          previous &&
          row.failedCount === previous.failedCount &&
          row.windowStartedAt.getTime() ===
            previous.windowStartedAt.getTime() &&
          (row.lockedUntil === null || row.lockedUntil <= at)
        ) {
          rows.set(keyOf(subject), {
            ...subject,
            failedCount: 0,
            windowStartedAt: at,
            lockedUntil: null,
          });
          count += 1;
        }
      }
      return count;
    },
  };
}

function throttleFor(repository, clock = () => now) {
  return createAuthThrottle({ repository, security, now: clock });
}

describe("auth throttle service", () => {
  it("enforces 5 failures, a 15-minute window and a 15-minute lockout", async () => {
    assert.equal(MAX_FAILED_ATTEMPTS, 5);
    assert.equal(WINDOW_MS, 15 * 60 * 1000);
    assert.equal(LOCKOUT_MS, 15 * 60 * 1000);

    const repository = createFakeRepository();
    let clock = now;
    const service = createAuthThrottle({
      repository,
      security,
      now: () => clock,
    });

    for (let attempt = 1; attempt <= 4; attempt += 1) {
      const snapshot = await service.assertLoginAllowed({ email, ip });
      assert.equal(snapshot.length, attempt === 1 ? 0 : 2);
      assert.equal(
        snapshot.every((row) => row.lockedUntil === null),
        true,
      );
      const result = await service.recordLoginFailure({ email, ip });
      assert.equal(result.locked, false);
      assert.equal(result.subjects[0].failedCount, attempt);
    }

    assert.equal(
      (await service.recordLoginFailure({ email, ip })).locked,
      true,
    );
    await assert.rejects(
      () => service.assertLoginAllowed({ email, ip }),
      (error) =>
        error instanceof ThrottleError &&
        error.code === "RATE_LIMITED" &&
        error.retryAfterSeconds === 900,
    );

    clock = new Date(now.getTime() + LOCKOUT_MS + 1000);
    assert.equal((await service.assertLoginAllowed({ email, ip })).length, 2);
  });

  it("uses G3 HMAC identifiers and stores no plaintext email or IP", () => {
    const throttle = throttleFor(createFakeRepository());
    const [account, address] = throttle.subjectsForLogin({ email, ip });

    assert.deepEqual(account, {
      subjectType: "account",
      subjectHash: accountIdentifier(normalizedEmail, throttleKey),
    });
    assert.deepEqual(address, {
      subjectType: "ip",
      subjectHash: ipIdentifier(ip, throttleKey),
    });
    for (const subject of [account, address]) {
      assert.match(subject.subjectHash, /^[0-9a-f]{64}$/);
      assert.equal(subject.subjectHash.includes(normalizedEmail), false);
      assert.equal(subject.subjectHash.includes(ip), false);
      assert.equal(subject.subjectHash.includes(canonicalIp(ip)), false);
    }
  });

  it("keeps TOTP failure namespaces separate from login subjects", async () => {
    const repository = createFakeRepository();
    const throttle = throttleFor(repository);
    const loginSubjects = throttle.subjectsForLogin({ email, ip });
    const totpSubjects = throttle.subjectsForTotp({ email, ip, challenge });

    assert.equal(new Set(totpSubjects.map(keyOf)).size, 3);
    for (const subject of totpSubjects) {
      assert.match(subject.subjectHash, /^[0-9a-f]{64}$/);
      assert.equal(
        loginSubjects.some((login) => keyOf(login) === keyOf(subject)),
        false,
      );
    }
    for (let attempt = 0; attempt < 5; attempt += 1) {
      assert.equal(
        (await throttle.recordTotpFailure({ email, ip, challenge })).locked,
        attempt === 4,
      );
    }
    await assert.rejects(() =>
      throttle.assertTotpAllowed({ email, ip, challenge }),
    );
    assert.equal((await throttle.assertLoginAllowed({ email, ip })).length, 0);

    for (let attempt = 0; attempt < 5; attempt += 1) {
      assert.equal(
        (await throttle.recordLoginFailure({ email, ip })).locked,
        attempt === 4,
      );
    }
    await assert.rejects(() =>
      throttle.assertTotpAllowed({ email, ip, challenge }),
    );
  });

  it("uses challenge hashes inside domain-separated TOTP subjects", () => {
    const throttle = throttleFor(createFakeRepository());
    const first = throttle.subjectsForTotp({ email, ip, challenge });
    const second = throttle.subjectsForTotp({
      email,
      ip,
      challenge: `${challenge}.different`,
    });

    assert.notEqual(first[1].subjectHash, second[1].subjectHash);
    assert.equal(
      first[1].subjectHash,
      throttle.subjectsForTotp({
        email,
        ip,
        challenge,
      })[1].subjectHash,
    );
    assert.equal(first[0].subjectHash.includes(hashToken(challenge)), false);
  });

  it("resets counters on success without clearing newer concurrent failures", async () => {
    const repository = createFakeRepository();
    const throttle = throttleFor(repository);
    const loginSubjects = throttle.subjectsForLogin({ email, ip });

    await throttle.recordLoginFailure({ email, ip });
    await throttle.recordLoginFailure({ email, ip });
    const staleSnapshot = loginSubjects.map((subject) => ({
      ...subject,
      failedCount: 2,
      windowStartedAt: now,
      lockedUntil: null,
    }));

    // A failure committed after the snapshot must survive a stale reset.
    await throttle.recordLoginFailure({ email, ip });
    assert.equal(
      await throttle.resetLoginOnSuccess({
        email,
        ip,
        snapshot: staleSnapshot,
      }),
      0,
    );
    assert.equal(repository.rows.size, 2);

    const freshSnapshot = await throttle.assertLoginAllowed({ email, ip });
    assert.equal(
      await throttle.resetLoginOnSuccess({
        email,
        ip,
        snapshot: freshSnapshot,
      }),
      2,
    );
    for (const row of repository.rows.values()) {
      assert.equal(row.failedCount, 0);
      assert.equal(row.lockedUntil, null);
    }
  });

  it("requires a validated key, valid clock and well-formed inputs", async () => {
    assert.throws(() =>
      createAuthThrottle({ repository: createFakeRepository(), security: {} }),
    );
    assert.throws(() =>
      createAuthThrottle({
        repository: createFakeRepository(),
        security: { throttleKey: Buffer.alloc(16, 1) },
      }),
    );

    const repository = createFakeRepository();
    const throttle = createAuthThrottle({
      repository,
      security,
      now: () => new Date("not-a-date"),
    });
    assert.throws(() => throttle.subjectsForLogin({ email: "", ip }));
    assert.throws(() =>
      throttle.subjectsForLogin({ email, ip: "999.999.999.999" }),
    );
    assert.throws(() => throttle.subjectsForTotp({ email, ip, challenge: "" }));
    await assert.rejects(
      () => throttle.assertLoginAllowed({ email, ip }),
      (error) => error.code === "CLOCK",
    );
  });
});
