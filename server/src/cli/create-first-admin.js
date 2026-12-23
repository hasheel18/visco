import { createInterface } from "node:readline/promises";
import { pathToFileURL } from "node:url";
import { stdin, stdout } from "node:process";

import { loadDbConfig } from "../config/index.js";
import { loadSecurityConfig } from "../config/security.js";
import { createAdminSessionsRepository } from "../repositories/admin-sessions.js";
import { createAdminsRepository } from "../repositories/admins.js";
import { newChallengeId, signChallenge } from "../security/challenges.js";
import { normalizeEmail } from "../security/identifiers.js";
import { assertPasswordPolicy, hashPassword } from "../security/password.js";
import { hashToken } from "../security/tokens.js";

const enrollmentLifetimeSeconds = 300;

function question(prompt) {
  const rl = createInterface({ input: stdin, output: stdout });
  return rl.question(prompt).finally(() => rl.close());
}

function readHidden(prompt) {
  return new Promise((resolve, reject) => {
    stdout.write(prompt);
    const wasRaw = stdin.isRaw;
    stdin.setRawMode(true);
    stdin.resume();
    let value = "";

    const cleanup = () => {
      stdin.off("data", onData);
      stdin.setRawMode(Boolean(wasRaw));
      stdin.pause();
    };
    const onData = (chunk) => {
      for (const char of chunk.toString("utf8")) {
        if (char === "\r" || char === "\n") {
          cleanup();
          stdout.write("\n");
          resolve(value);
          return;
        }
        if (char === "\u0003") {
          cleanup();
          stdout.write("\n");
          reject(new Error("Input cancelled."));
          return;
        }
        if (char === "\u007f" || char === "\b") {
          value = value.slice(0, -1);
        } else if (char >= " ") {
          value += char;
        }
      }
    };
    stdin.on("data", onData);
  });
}

export async function createFirstAdmin({ env = process.env } = {}) {
  if (!stdin.isTTY) {
    throw new Error(
      "An interactive terminal is required for first-admin creation.",
    );
  }
  const dbConfig = loadDbConfig(env);
  const security = loadSecurityConfig(env);
  if (
    !Buffer.isBuffer(security?.challengeKey) ||
    security.challengeKey.length !== 32
  ) {
    throw new Error(
      "CHALLENGE_KEY is required to issue an enrollment invitation.",
    );
  }

  const adminsRepository = createAdminsRepository({ config: dbConfig });
  const sessionRepository = createAdminSessionsRepository({ config: dbConfig });

  const email = normalizeEmail(await question("Admin email: "));
  const displayName = (await question("Display name: ")).trim();
  const password = await readHidden("Password (minimum 15 characters): ");
  const confirmation = await readHidden("Confirm password: ");
  if (password !== confirmation) {
    throw new Error("Passwords do not match.");
  }
  assertPasswordPolicy(password);
  const passwordHash = await hashPassword(password);

  const now = new Date();
  let adminId;
  await adminsRepository.withFirstAdminLock(async (lockedAdmins) => {
    if ((await lockedAdmins.countAdmins()) > 0) {
      throw new Error(
        "An administrator already exists; refusing to create another.",
      );
    }
    adminId = await lockedAdmins.createFirstAdmin({
      email,
      displayName,
      passwordHash,
      now,
    });
  });

  const issuedSeconds = Math.floor(now.getTime() / 1000);
  const expiresSeconds = issuedSeconds + enrollmentLifetimeSeconds;
  const invitation = signChallenge(
    {
      p: "initial_enrollment",
      a: adminId,
      j: newChallengeId(),
      iat: issuedSeconds,
      exp: expiresSeconds,
    },
    security.challengeKey,
  );
  await sessionRepository.createPending({
    adminId,
    tokenHash: hashToken(invitation),
    expiresAt: new Date(expiresSeconds * 1000),
    lastActivityAt: new Date(issuedSeconds * 1000),
  });

  stdout.write("\nFirst administrator created.\n");
  stdout.write(
    "Deliver this single-use enrollment invitation to the intended administrator over a secure channel; it expires in 5 minutes:\n",
  );
  stdout.write(`${invitation}\n`);
  stdout.write("Open /admin/enroll?token=<invitation> to enroll TOTP.\n");
}

async function main() {
  await createFirstAdmin();
}

const invokedDirectly =
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (invokedDirectly) {
  main().catch((error) => {
    const safe =
      /already exists|first-admin lock|interactive terminal|CHALLENGE_KEY|Passwords do not match|at least 15 characters|cancelled/i.test(
        error?.message ?? "",
      )
        ? error.message
        : "First-admin creation failed.";
    console.error(`[visco-first-admin] ${safe}`);
    process.exitCode = 1;
  });
}
