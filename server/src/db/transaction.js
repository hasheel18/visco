import { loadDbConfig } from "../config/index.js";
import { dbPool } from "./pool.js";

/**
 * Run a unit of work on one pooled connection inside a MySQL transaction.
 * The callback receives that connection so every statement shares the same
 * transaction. An injected getConnection is used by unit tests only.
 */
export async function withTransaction(
  callback,
  config = loadDbConfig(),
  options = {},
) {
  const getConnection =
    options.getConnection ??
    (async () => dbPool.getPool(config).getConnection());

  const connection = await getConnection();
  let transactionStarted = false;
  let failed = false;
  let pendingError = null;
  let releaseError = null;
  let result;

  try {
    await connection.beginTransaction();
    transactionStarted = true;
    result = await callback(connection);
    await connection.commit();
  } catch (error) {
    failed = true;
    pendingError = error;
    if (transactionStarted) {
      try {
        await connection.rollback();
      } catch {
        // Preserve the original failure if rollback also fails.
      }
    }
  } finally {
    try {
      connection.release();
    } catch (error) {
      releaseError = error;
    }
  }

  if (failed) {
    throw pendingError;
  }
  if (releaseError) {
    throw releaseError;
  }
  return result;
}
