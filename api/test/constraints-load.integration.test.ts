import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { resolveConstraintFile, upsertConstraints } from "../src/constraints/load.js";
import { createPool } from "../src/db/client.js";
import { migrate } from "../src/db/migrate.js";
import { migrationsDir, repoRoot } from "../src/paths.js";
import { parseConstraints } from "../src/rules/constraint.js";
import { seedDesk } from "../src/seed/desk.js";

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

  it("loads the README command from the repo root and seed keeps the row", async () => {
    await seedDesk(pool);
    const seeded = await pool.query<{ person_id: number; kind: string; value: number }>(
      "SELECT person_id, kind, value FROM pitcher_constraints ORDER BY person_id",
    );
    expect(seeded.rows).toEqual([{ person_id: 42, kind: "pitch_cap", value: 25 }]);
    const stdout = execFileSync("pnpm", ["constraints:load", "fixtures/constraints.json"], {
      cwd: repoRoot(),
      encoding: "utf8",
      env: { ...process.env, DATABASE_URL: databaseUrl },
    });
    expect(stdout).toContain("upserted 1");
    const again = await pool.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM pitcher_constraints WHERE person_id = 42",
    );
    expect(again.rows[0]?.n).toBe(1);
    expect(
      resolveConstraintFile("fixtures/constraints.json", { INIT_CWD: repoRoot() }, "/tmp"),
    ).toBe(path.join(repoRoot(), "fixtures/constraints.json"));
  });
});
