import { loadDbConfig } from "../config/index.js";
import {
  createProductionMigrationRunner,
  MigrationError,
} from "./migrations.js";

const command = process.argv[2];

if (command !== "status" && command !== "up") {
  console.error("Usage: node src/db/migrate-cli.js <status|up>");
  process.exit(1);
}

async function main() {
  const { runner, close } = createProductionMigrationRunner(loadDbConfig());
  try {
    const result =
      command === "status" ? await runner.status() : await runner.up();
    console.log(JSON.stringify(result, null, 2));
  } catch (error) {
    if (error instanceof MigrationError) {
      console.error(`[visco-migrations] ${error.code}: ${error.message}`);
    } else {
      console.error("[visco-migrations] operation failed.");
    }
    process.exitCode = 1;
  } finally {
    await close();
  }
}

main().catch(() => {
  console.error("[visco-migrations] operation failed.");
  process.exit(1);
});
