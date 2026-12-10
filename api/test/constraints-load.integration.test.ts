import { readFileSync } from "node:fs";
import path from "node:path";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { upsertConstraints } from "../src/constraints/load.js";
import { createPool } from "../src/db/client.js";
import { migrate } from "../src/db/migrate.js";
import { migrationsDir, repoRoot } from "../src/paths.js";
import { parseConstraints } from "../src/rules/constraint.js";

const databaseUrl =
  process.env.TEST_DATABASE_URL ??
  process.env.DATABASE_URL ??
  "postgresql://dugout:dugout@127.0.0.1:5432/dugout";

describe("constraints load", () => {
  let pool: pg.Pool;

  beforeAll(async () => {
    pool = createPool(databaseUrl);
    await migrate(pool, "up", migrationsDir());
    await pool.query(
      "INSERT INTO people (id, full_name) VALUES (42, 'Rehab Arm') ON CONFLICT (id) DO NOTHING",
    );
  });

  afterAll(async () => {
    await pool.query("DELETE FROM pitcher_constraints WHERE person_id = 42");
    await pool.end();
  });

  it("upserts the same file twice without a second row", async () => {
    const file = path.join(repoRoot(), "fixtures/constraints.json");
    const rows = parseConstraints(JSON.parse(readFileSync(file, "utf8")));
    await upsertConstraints(pool, rows);
    await upsertConstraints(pool, rows);
    const stored = await pool.query<{
      person_id: number;
      kind: string;
      value: number | null;
      reason: string;
      n: number;
    }>(
      `SELECT person_id, kind, value, reason,
              (SELECT count(*)::int FROM pitcher_constraints WHERE person_id = 42) AS n
       FROM pitcher_constraints WHERE person_id = 42`,
    );
    expect(stored.rows).toEqual([
      { person_id: 42, kind: "pitch_cap", value: 25, reason: "rehab", n: 1 },
    ]);
  });
});
