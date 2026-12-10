import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import pg from "pg";
import { STATEMENT_TIMEOUT_MS } from "../config.js";
import { ErrorCode, graphqlError } from "../graphql/guards.js";
import { prefixSql } from "../observe/context.js";
import * as schema from "./schema.js";
import {
  currentResponse,
  isStatementTimeout,
  markResponse,
  noteStatementTimeout,
} from "./timeout.js";

export type Database = NodePgDatabase<typeof schema>;

const QUERY_MARK = Symbol.for("dugout.query-timeout-mark");

function installQueryTimeoutMark(): void {
  const host = globalThis as typeof globalThis & { [QUERY_MARK]?: true };
  if (host[QUERY_MARK]) {
    return;
  }
  host[QUERY_MARK] = true;
  const original = pg.Client.prototype.query;
  pg.Client.prototype.query = function query(this: pg.Client, ...args: unknown[]) {
    const res = currentResponse();
    const last = args.at(-1);
    if (typeof last === "function") {
      const callback = last as (error: unknown, result?: unknown) => unknown;
      args[args.length - 1] = (error: unknown, result?: unknown) => {
        if (isStatementTimeout(error)) {
          markResponse(res);
        }
        return callback(error, result);
      };
    }
    const pending: unknown = original.apply(this, args as never);
    if (pending instanceof Promise) {
      return pending.then(
        (value) => value,
        (error: unknown) => {
          if (isStatementTimeout(error)) {
            markResponse(res);
          }
          throw error;
        },
      );
    }
    return pending;
  } as typeof original;
}

export function createPool(
  databaseUrl: string,
  options?: { statementTimeoutMs?: number; connectionTimeoutMs?: number },
): pg.Pool {
  installQueryTimeoutMark();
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
    noteStatementTimeout();
    throw graphqlError(
      ErrorCode.StatementTimeout,
      "the database canceled the query (statement timeout)",
    );
  }
  throw error;
}

export async function ping(pool: pg.Pool): Promise<"ok" | "down"> {
  try {
    await pool.query("SELECT 1");
    return "ok";
  } catch {
    return "down";
  }
}
