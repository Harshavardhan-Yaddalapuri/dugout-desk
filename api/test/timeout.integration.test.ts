import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPool } from "../src/db/client.js";
import { isStatementTimeout, statementTimeoutResponse } from "../src/db/timeout.js";

const databaseUrl =
  process.env.TEST_DATABASE_URL ??
  process.env.DATABASE_URL ??
  "postgresql://dugout:dugout@127.0.0.1:5432/dugout";

describe("statement timeout", () => {
  let pool: pg.Pool;

  beforeAll(() => {
    pool = createPool(databaseUrl);
  });

  afterAll(async () => {
    await pool.end();
  });

  it("returns JSON 503 with the request id when a query is canceled", async () => {
    const client = await pool.connect();
    let thrown: unknown;
    try {
      await client.query("BEGIN");
      await client.query("SET LOCAL statement_timeout = '100ms'");
      await client.query("SELECT pg_sleep(1)");
    } catch (error) {
      thrown = error;
    } finally {
      await client.query("ROLLBACK").catch(() => undefined);
      client.release();
    }
    expect(isStatementTimeout(thrown)).toBe(true);
    const response = statementTimeoutResponse("req-timeout-1");
    expect(response.status).toBe(503);
    expect(response.body).toEqual({ error: "statement timeout", requestId: "req-timeout-1" });
  });
});
