import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { describe, it } from "node:test";

import {
  ABSOLUTE_LIFETIME_MS,
  CHALLENGE_LIFETIME_MS,
  INACTIVITY_TIMEOUT_MS,
} from "../../src/config/session.js";
import {
  newChallengeId,
  signChallenge,
  verifyChallenge,
} from "../../src/security/challenges.js";
import { hashToken } from "../../src/security/tokens.js";
import {
  generateTotpCode,
  generateTotpSecret,
} from "../../src/security/totp.js";
import { encryptTotpSecret } from "../../src/security/totp-crypto.js";
import { createSessionService } from "../../src/services/session-service.js";

const challengeKey = Buffer.alloc(32, 1);
const totpKey = Buffer.alloc(32, 2);
const security = { challengeKey, totpEncryptionKey: totpKey };
const secret = generateTotpSecret();
const totpSecretBlob = encryptTotpSecret(Buffer.from(secret), totpKey);

function activeAdmin() {
  return { id: 1, is_active: 1, totp_enrolled_at: new Date() };
}

function createRepository(overrides = {}) {
  const calls = [];
  const base = {
    createPending: async (input) => {
      calls.push(["createPending", input]);
      return 11;
    },
    findByTokenHash: async (input) => {
      calls.push(["findByTokenHash", input]);
      return {
        id: 11,
        adminId: 1,
        tokenHash: input,
        totpVerifiedAt: new Date(),
        lastActivityAt: new Date(),
        expiresAt: new Date(),
      };
    },
    findActiveSessionByHash: async (input) => {
      calls.push(["findActiveSessionByHash", input]);
      return null;
    },
    touchActivity: async (input) => {
      calls.push(["touchActivity", input]);
      return true;
    },
    consumeChallengeAndAuthenticate: async (input) => {
      calls.push(["consume", input]);
      return true;
    },
    rotate: async (input) => {
      calls.push(["rotate", input]);
      return true;
    },
    revoke: async (input) => {
      calls.push(["revoke", input]);
      return true;
    },
    revokeAllForAdmin: async (input) => {
      calls.push(["revokeAll", input]);
      return 1;
    },
    revokeInactiveByTokenHash: async (input) => {
      calls.push(["revokeInactive", input]);
      return true;
    },
  };
  return { repository: { ...base, ...overrides }, calls };
}

function signRaw(payload) {
  const encoded = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const signature = createHmac("sha256", challengeKey)
    .update(encoded)
    .digest("base64url");
  return `${encoded}.${signature}`;
}

describe("session service", () => {
  it("persists a password-only challenge without authenticating", async () => {
    const { repository, calls } = createRepository();
    const service = createSessionService({ repository, security });
    const admin = activeAdmin();

    const issued = await service.issuePendingChallenge({ admin });
    const pendingInput = calls.find((call) => call[0] === "createPending")[1];

    assert.match(pendingInput.tokenHash, /^[0-9a-f]{64}$/);
    assert.notEqual(pendingInput.tokenHash, issued.challenge);
    assert.equal(pendingInput.adminId, 1);
    assert.equal(
      pendingInput.expiresAt.getTime() - pendingInput.lastActivityAt.getTime(),
      CHALLENGE_LIFETIME_MS,
    );
    assert.equal(issued.pending.totpVerifiedAt, null);
    assert.deepEqual(Object.keys(issued.pending).sort(), [
      "adminId",
      "expiresAt",
      "id",
      "lastActivityAt",
      "totpVerifiedAt",
    ]);

    const payload = verifyChallenge(issued.challenge, challengeKey, [
      "login_verify",
    ]);
    assert.equal(payload.a, 1);
    assert.equal(payload.p, "login_verify");

    repository.findActiveSessionByHash = async () => ({
      id: 11,
      adminId: 1,
      tokenHash: pendingInput.tokenHash,
      totpVerifiedAt: null,
      lastActivityAt: new Date(),
      expiresAt: new Date(Date.now() + CHALLENGE_LIFETIME_MS),
    });
    assert.equal(await service.resolve(issued.challenge), null);
  });
});

describe("session transition", () => {
  it("replaces the challenge hash and sets a twelve-hour absolute expiry", async () => {
    const { repository, calls } = createRepository();
    const service = createSessionService({ repository, security });
    const admin = activeAdmin();
    const issued = await service.issuePendingChallenge({ admin });
    const code = await generateTotpCode(secret);

    const result = await service.completeTotp({
      challengeToken: issued.challenge,
      code,
      admin,
      totpSecretBlob,
    });
    const consumeInput = calls.find((call) => call[0] === "consume")[1];

    assert.notEqual(result.token, issued.challenge);
    assert.match(consumeInput.sessionHash, /^[0-9a-f]{64}$/);
    assert.notEqual(consumeInput.sessionHash, consumeInput.challengeHash);
    assert.equal(consumeInput.adminId, 1);
    assert.equal(
      consumeInput.expiresAt.getTime() - consumeInput.totpVerifiedAt.getTime(),
      ABSOLUTE_LIFETIME_MS,
    );
    assert.equal(
      consumeInput.expiresAt.getTime() - consumeInput.lastActivityAt.getTime(),
      ABSOLUTE_LIFETIME_MS,
    );
    assert.deepEqual(Object.keys(result.session).sort(), [
      "adminId",
      "expiresAt",
      "id",
      "lastActivityAt",
      "totpVerifiedAt",
    ]);
  });

  it("allows only one winner for concurrent or replayed verification", async () => {
    let consumed = false;
    const { repository } = createRepository({
      consumeChallengeAndAuthenticate: async () => {
        if (consumed) {
          return false;
        }
        consumed = true;
        return true;
      },
    });
    const service = createSessionService({ repository, security });
    const admin = activeAdmin();
    const issued = await service.issuePendingChallenge({ admin });
    const code = await generateTotpCode(secret);
    const request = () =>
      service.completeTotp({
        challengeToken: issued.challenge,
        code,
        admin,
        totpSecretBlob,
      });

    const outcomes = await Promise.allSettled([request(), request()]);
    assert.equal(
      outcomes.filter((outcome) => outcome.status === "fulfilled").length,
      1,
    );
    assert.equal(
      outcomes.filter((outcome) => outcome.status === "rejected").length,
      1,
    );
    assert.equal(
      outcomes.find((outcome) => outcome.status === "rejected").reason.code,
      "CHALLENGE_CONSUMED",
    );
    await assert.rejects(
      request(),
      (error) => error.code === "CHALLENGE_CONSUMED",
    );
  });

  it("rejects a failed TOTP code without consuming the challenge", async () => {
    const { repository, calls } = createRepository();
    const service = createSessionService({
      repository,
      security,
      primitives: { verifyTotpCode: async () => false },
    });
    const admin = activeAdmin();
    const issued = await service.issuePendingChallenge({ admin });

    await assert.rejects(
      () =>
        service.completeTotp({
          challengeToken: issued.challenge,
          code: "123456",
          admin,
          totpSecretBlob,
        }),
      (error) => error.code === "TOTP_INVALID",
    );
    assert.equal(
      calls.some((call) => call[0] === "consume"),
      false,
    );
  });

  it("rejects expired, wrong-purpose and foreign challenges", async () => {
    const { repository } = createRepository();
    const service = createSessionService({ repository, security });
    const admin = activeAdmin();
    const code = await generateTotpCode(secret);
    const nowSeconds = Math.floor(Date.now() / 1000);
    const expired = signRaw({
      v: 1,
      p: "login_verify",
      a: 1,
      j: newChallengeId(),
      iat: nowSeconds - 600,
      exp: nowSeconds - 300,
    });
    const wrongPurpose = signChallenge(
      { p: "factor_change", a: 1, exp: nowSeconds + 300 },
      challengeKey,
    );
    const foreign = signChallenge(
      { p: "login_verify", a: 2, exp: nowSeconds + 300 },
      challengeKey,
    );

    for (const [token, codeExpected] of [
      [expired, "CHALLENGE_EXPIRED"],
      [wrongPurpose, "CHALLENGE_INVALID"],
      [foreign, "CHALLENGE_INVALID"],
    ]) {
      await assert.rejects(
        () =>
          service.completeTotp({
            challengeToken: token,
            code,
            admin,
            totpSecretBlob,
          }),
        (error) => error.code === codeExpected,
      );
    }
  });

  it("rejects an inactive administrator at both boundaries", async () => {
    const { repository, calls } = createRepository();
    const service = createSessionService({ repository, security });
    const inactive = { ...activeAdmin(), is_active: 0 };

    await assert.rejects(
      () => service.issuePendingChallenge({ admin: inactive }),
      (error) => error.code === "ADMIN_INACTIVE",
    );

    const issued = await service.issuePendingChallenge({
      admin: activeAdmin(),
    });
    const code = await generateTotpCode(secret);
    await assert.rejects(
      () =>
        service.completeTotp({
          challengeToken: issued.challenge,
          code,
          admin: inactive,
          totpSecretBlob,
        }),
      (error) => error.code === "ADMIN_INACTIVE",
    );
    assert.equal(
      calls.some((call) => call[0] === "consume"),
      false,
    );
  });
});

describe("session lifecycle", () => {
  const token = "S".repeat(43);
  const sessionRow = {
    id: 9,
    adminId: 1,
    tokenHash: hashToken(token),
    totpVerifiedAt: new Date("2026-12-20T09:00:00.000Z"),
    lastActivityAt: new Date("2026-12-20T09:30:00.000Z"),
    expiresAt: new Date("2026-12-20T21:00:00.000Z"),
  };

  it("uses the exact inactivity cutoff and never extends absolute expiry", async () => {
    let lookup;
    let touch;
    const { repository, calls } = createRepository({
      findActiveSessionByHash: async (input) => {
        lookup = input;
        return { ...sessionRow };
      },
      touchActivity: async (input) => {
        touch = input;
        return true;
      },
    });
    const at = new Date("2026-12-20T10:00:00.000Z");
    const service = createSessionService({
      repository,
      security,
      now: () => at,
    });

    const session = await service.resolve(token);

    assert.ok(session);
    assert.equal(
      at.getTime() - lookup.inactivityCutoff.getTime(),
      INACTIVITY_TIMEOUT_MS,
    );
    assert.equal(lookup.nowAt.getTime(), at.getTime());
    assert.deepEqual(touch, {
      id: 9,
      tokenHash: hashToken(token),
      at,
      nowAt: at,
      inactivityCutoff: lookup.inactivityCutoff,
    });
    assert.equal(session.lastActivityAt.getTime(), at.getTime());
    assert.equal(session.expiresAt.getTime(), sessionRow.expiresAt.getTime());
    assert.equal(
      calls.some(
        (call) => call[0] === "findByTokenHash" || call[0] === "revokeInactive",
      ),
      false,
    );
  });

  it("does not authenticate when the conditional touch loses a race", async () => {
    const { repository } = createRepository({
      findActiveSessionByHash: async () => ({ ...sessionRow }),
      touchActivity: async () => false,
    });
    const service = createSessionService({
      repository,
      security,
      now: () => new Date("2026-12-20T10:00:00.000Z"),
    });

    assert.equal(await service.resolve(token), null);
  });

  it("rotates tokens without changing absolute expiry and detects conflicts", async () => {
    const { repository, calls } = createRepository({
      findActiveSessionByHash: async () => ({ ...sessionRow }),
    });
    const service = createSessionService({
      repository,
      security,
      now: () => new Date("2026-12-20T10:00:00.000Z"),
    });

    const rotated = await service.rotateSession({ token });
    const rotateInput = calls.find((call) => call[0] === "rotate")[1];

    assert.notEqual(rotated.token, token);
    assert.equal(rotateInput.oldHash, hashToken(token));
    assert.match(rotateInput.newHash, /^[0-9a-f]{64}$/);
    assert.equal(rotateInput.expiresAt, undefined);
    assert.equal(
      rotated.session.expiresAt.getTime(),
      sessionRow.expiresAt.getTime(),
    );

    repository.rotate = async () => false;
    await assert.rejects(
      () => service.rotateSession({ token }),
      (error) => error.code === "SESSION_CONFLICT",
    );
  });

  it("revokes a single session and all sessions for an admin", async () => {
    const { repository, calls } = createRepository();
    const service = createSessionService({ repository, security });

    assert.equal(await service.revokeSession({ token }), true);
    assert.equal(calls.find((call) => call[0] === "revoke")[1].id, 11);
    assert.equal(await service.revokeAllForAdmin({ adminId: 1 }), 1);
    assert.equal(calls.find((call) => call[0] === "revokeAll")[1].adminId, 1);
  });

  it("never returns tokens or hashes in session DTOs", async () => {
    const { repository } = createRepository({
      findActiveSessionByHash: async () => ({ ...sessionRow }),
    });
    const service = createSessionService({ repository, security });
    const session = await service.resolve(token);
    const serialized = JSON.stringify(session);

    assert.equal(serialized.includes(token), false);
    assert.equal(serialized.includes(sessionRow.tokenHash), false);
    assert.equal(serialized.includes("challenge"), false);
  });
});

describe("inactive administrator lazy revocation", () => {
  const token = "R".repeat(43);
  const tokenHash = hashToken(token);
  const liveRow = {
    id: 9,
    adminId: 1,
    tokenHash,
    totpVerifiedAt: new Date("2026-12-20T09:00:00.000Z"),
    lastActivityAt: new Date("2026-12-20T09:30:00.000Z"),
    expiresAt: new Date("2026-12-20T21:00:00.000Z"),
    revokedAt: null,
  };

  it("lazily revokes a live verified session after failed resolution", async () => {
    const events = [];
    let revokeInput;
    const { repository } = createRepository({
      findActiveSessionByHash: async () => {
        events.push("findActiveSessionByHash");
        return null;
      },
      findByTokenHash: async () => {
        events.push("findByTokenHash");
        return { ...liveRow };
      },
      revokeInactiveByTokenHash: async (input) => {
        events.push("revokeInactive");
        revokeInput = input;
        return true;
      },
    });
    const service = createSessionService({ repository, security });

    assert.equal(await service.resolve(token), null);
    assert.deepEqual(events, [
      "findActiveSessionByHash",
      "findByTokenHash",
      "revokeInactive",
    ]);
    assert.equal(revokeInput.tokenHash, tokenHash);
    assert.ok(revokeInput.at instanceof Date);
  });

  it("lazily revokes after a failed activity touch", async () => {
    const events = [];
    const { repository } = createRepository({
      findActiveSessionByHash: async () => {
        events.push("findActiveSessionByHash");
        return { ...liveRow };
      },
      touchActivity: async () => {
        events.push("touchActivity");
        return false;
      },
      findByTokenHash: async () => {
        events.push("findByTokenHash");
        return { ...liveRow };
      },
      revokeInactiveByTokenHash: async () => {
        events.push("revokeInactive");
        return true;
      },
    });
    const service = createSessionService({ repository, security });

    assert.equal(await service.resolve(token), null);
    assert.deepEqual(events, [
      "findActiveSessionByHash",
      "touchActivity",
      "findByTokenHash",
      "revokeInactive",
    ]);
  });

  it("never issues a revocation UPDATE for arbitrary invalid tokens", async () => {
    const events = [];
    const { repository } = createRepository({
      findActiveSessionByHash: async () => {
        events.push("findActiveSessionByHash");
        return null;
      },
      findByTokenHash: async () => {
        events.push("findByTokenHash");
        return null;
      },
      revokeInactiveByTokenHash: async () => {
        events.push("revokeInactive");
        return true;
      },
    });
    const service = createSessionService({ repository, security });

    assert.equal(await service.resolve(token), null);
    assert.deepEqual(events, ["findActiveSessionByHash", "findByTokenHash"]);
  });

  it("never revokes pending or already-revoked sessions", async () => {
    for (const row of [
      { ...liveRow, totpVerifiedAt: null },
      { ...liveRow, revokedAt: new Date("2026-12-20T09:45:00.000Z") },
    ]) {
      const events = [];
      const { repository } = createRepository({
        findActiveSessionByHash: async () => {
          events.push("findActiveSessionByHash");
          return null;
        },
        findByTokenHash: async () => {
          events.push("findByTokenHash");
          return row;
        },
        revokeInactiveByTokenHash: async () => {
          events.push("revokeInactive");
          return true;
        },
      });
      const service = createSessionService({ repository, security });

      assert.equal(await service.resolve(token), null);
      assert.equal(events.includes("revokeInactive"), false);
    }
  });

  it("swallows lazy cleanup failures without converting denial into a 500", async () => {
    const { repository } = createRepository({
      findActiveSessionByHash: async () => null,
      findByTokenHash: async () => ({ ...liveRow }),
      revokeInactiveByTokenHash: async () => {
        throw new Error("read-only replica");
      },
    });
    const service = createSessionService({ repository, security });

    assert.equal(await service.resolve(token), null);
  });
});
