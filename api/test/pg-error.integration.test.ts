import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPool } from "../src/db/client.js";
import { migrate } from "../src/db/migrate.js";
import { captureError, MemoryErrorStore } from "../src/observe/stores.js";
import { migrationsDir } from "../src/paths.js";

const databaseUrl =
  process.env.TEST_DATABASE_URL ??
  process.env.DATABASE_URL ??
  "postgresql://dugout:dugout@127.0.0.1:5432/dugout";

describe("postgres error capture", () => {
  let pool: pg.Pool;

  beforeAll(async () => {
    pool = createPool(databaseUrl);
    await migrate(pool, "up", migrationsDir());
  });

  afterAll(async () => {
    await pool.query("DROP TABLE IF EXISTS p6_probe_renamed");
    await pool.query("DROP TABLE IF EXISTS p6_probe");
    await pool.end();
  });

  it("stores the pg code and not the sql after a table is renamed", async () => {
    await pool.query("DROP TABLE IF EXISTS p6_probe_renamed");
    await pool.query("DROP TABLE IF EXISTS p6_probe");
    await pool.query("CREATE TABLE p6_probe (id integer)");
    await pool.query("ALTER TABLE p6_probe RENAME TO p6_probe_renamed");
    let thrown: unknown;
    try {
      await pool.query("SELECT id FROM p6_probe");
    } catch (error) {
      thrown = error;
    }
    const row = await captureError(new MemoryErrorStore(), {
      error: thrown,
      route: "/board",
      requestId: "pg-1",
      at: "2024-06-18T12:00:00.000Z",
      release: "dev",
    });
    expect(row.errorClass).toBe("pg 42P01");
    expect(row.message).toBe("");
    expect(JSON.stringify(row)).not.toContain("SELECT");
    expect(JSON.stringify(row)).not.toContain("p6_probe");
  });
});
