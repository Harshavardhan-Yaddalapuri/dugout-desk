import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPool } from "../src/db/client.js";
import { migrate } from "../src/db/migrate.js";
import { migrationsDir } from "../src/paths.js";
import { seedDesk } from "../src/seed/desk.js";

const databaseUrl =
  process.env.TEST_DATABASE_URL ??
  process.env.DATABASE_URL ??
  "postgresql://dugout:dugout@127.0.0.1:5432/dugout";

describe("seed lock", () => {
  let pool: pg.Pool;

  beforeAll(async () => {
    pool = createPool(databaseUrl);
    await migrate(pool, "up", migrationsDir());
  });

  afterAll(async () => {
    await pool.end();
  });

  it("truncates while another session is idle in a transaction", async () => {
    const blocker = await pool.connect();
    blocker.on("error", () => undefined);
    await blocker.query("BEGIN");
    await blocker.query("SELECT 1 FROM pitches");
    await seedDesk(pool);
    blocker.release(true);
    const rows = await pool.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM pitcher_constraints WHERE person_id = 42",
    );
    expect(rows.rows[0]?.n).toBe(1);
  });
});
