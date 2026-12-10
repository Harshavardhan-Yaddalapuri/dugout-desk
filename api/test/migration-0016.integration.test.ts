import { readFileSync } from "node:fs";
import path from "node:path";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPool } from "../src/db/client.js";
import { migrate } from "../src/db/migrate.js";
import { migrationsDir } from "../src/paths.js";

const databaseUrl =
  process.env.TEST_DATABASE_URL ??
  process.env.DATABASE_URL ??
  "postgresql://dugout:dugout@127.0.0.1:5432/dugout";

async function columns(pool: pg.Pool, table: string): Promise<string[]> {
  const result = await pool.query<{ column_name: string }>(
    `SELECT column_name FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = $1
     ORDER BY column_name`,
    [table],
  );
  return result.rows.map((row) => row.column_name);
}

describe("migration 0016", () => {
  let pool: pg.Pool;

  beforeAll(async () => {
    pool = createPool(databaseUrl);
  });

  afterAll(async () => {
    await migrate(pool, "up", migrationsDir());
    await pool.end();
  });

  it("goes up, down, and up", async () => {
    const dir = migrationsDir();
    await migrate(pool, "up", dir);
    expect(await columns(pool, "request_metrics")).toContain("histogram");
    expect(await columns(pool, "alerts")).toEqual(
      expect.arrayContaining(["webhook_attempts", "delivered_at"]),
    );
    await pool.query(readFileSync(path.join(dir, "0016_observe_fix.down.sql"), "utf8"));
    await pool.query("DELETE FROM schema_migrations WHERE version = '0016_observe_fix'");
    expect(await columns(pool, "request_metrics")).not.toContain("histogram");
    expect(await columns(pool, "alerts")).not.toContain("webhook_attempts");
    expect(await columns(pool, "alerts")).not.toContain("delivered_at");
    const ran = await migrate(pool, "up", dir);
    expect(ran).toContain("0016_observe_fix");
    expect(await columns(pool, "request_metrics")).toContain("histogram");
    expect(await columns(pool, "alerts")).toEqual(
      expect.arrayContaining(["webhook_attempts", "delivered_at"]),
    );
  });
});
