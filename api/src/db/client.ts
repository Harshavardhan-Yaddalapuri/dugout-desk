import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import pg from "pg";
import { STATEMENT_TIMEOUT_MS } from "../config.js";
import { ErrorCode, graphqlError } from "../graphql/guards.js";
import { prefixSql } from "../observe/context.js";
import * as schema from "./schema.js";

export type Database = NodePgDatabase<typeof schema>;

export function createPool(
  databaseUrl: string,
  options?: { statementTimeoutMs?: number; connectionTimeoutMs?: number },
): pg.Pool {
  const pool = new pg.Pool({
    connectionString: databaseUrl,
    application_name: "dugout-desk",
    statement_timeout: options?.statementTimeoutMs ?? STATEMENT_TIMEOUT_MS,
    connectionTimeoutMillis: options?.connectionTimeoutMs ?? 5000,
    max: 3,
  });
  pool.on("error", () => undefined);
  const raw = pool.query.bind(pool);
  pool.query = ((config: unknown, values?: unknown) => {
    if (typeof config === "string") {
      return raw(prefixSql(config), values as never);
    }
    if (
      config &&
      typeof config === "object" &&
      "text" in config &&
      typeof (config as { text?: unknown }).text === "string"
    ) {
      (config as { text: string }).text = prefixSql((config as { text: string }).text);
    }
    return raw(config as never, values as never);
  }) as pg.Pool["query"];
  return pool;
}

export function createDatabase(pool: pg.Pool): Database {
  return drizzle(pool, { schema });
}

export function mapDatabaseError(error: unknown): never {
  if (isStatementTimeout(error)) {
    throw graphqlError(
      ErrorCode.StatementTimeout,
      "the database canceled the query (statement timeout)",
    );
  }
  throw error;
}

function isStatementTimeout(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "57014";
}

export async function ping(pool: pg.Pool): Promise<"ok" | "down"> {
  try {
    await pool.query("SELECT 1");
    return "ok";
  } catch {
    return "down";
  }
}
