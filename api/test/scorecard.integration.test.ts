import { readFileSync } from "node:fs";
import path from "node:path";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CLUB_TEAM_ID } from "../src/config.js";
import { createPool } from "../src/db/client.js";
import { migrate } from "../src/db/migrate.js";
import { migrationsDir, repoRoot } from "../src/paths.js";
import { PostgresRepository } from "../src/repository/postgres.js";
import { defaultRules, parseRules } from "../src/rules/defaults.js";
import { canonicalScorecard, rollup, rulesHash, scoreRange } from "../src/scorecard/score.js";
import { countScorecard, upsertScorecard } from "../src/scorecard/store.js";
import { seedDesk } from "../src/seed/desk.js";

const databaseUrl =
  process.env.TEST_DATABASE_URL ??
  process.env.DATABASE_URL ??
  "postgresql://dugout:dugout@127.0.0.1:5432/dugout";

const from = "2024-05-01";
const to = "2024-05-02";

describe("scorecard postgres", () => {
  let pool: pg.Pool;

  beforeAll(async () => {
    pool = createPool(databaseUrl);
    await migrate(pool, "up", migrationsDir());
    await seedDesk(pool);
  });

  afterAll(async () => {
    await pool.end();
  });

  it("writes the replay once and leaves the same rows on the second run", async () => {
    const repo = new PostgresRepository(pool);
    const entries = await scoreRange(repo, {
      clubId: CLUB_TEAM_ID,
      from,
      to,
      rules: defaultRules,
    });
    await upsertScorecard(pool, entries);
    const first = await countScorecard(pool);
    await upsertScorecard(pool, entries);
    const second = await countScorecard(pool);
    expect(second).toBe(first);
    expect(first).toBe(entries.length);
    const text = canonicalScorecard(
      rollup(entries, { from, to, rulesHash: rulesHash(defaultRules) }),
    );
    const committed = readFileSync(path.join(repoRoot(), "results/scorecard-p3.json"), "utf8");
    expect(text).toBe(committed);
  });

  it("stores a new rules hash beside the old rows", async () => {
    const hash = rulesHash(defaultRules);
    const before = await pool.query<{ verdict: string; outcome: string }>(
      `SELECT verdict, outcome FROM scorecard_entries
       WHERE game_pk = 5001 AND person_id = 101 AND rules_hash = $1`,
      [hash],
    );
    expect(before.rows).toEqual([{ verdict: "Down", outcome: "hit" }]);
    const changed = parseRules({ ...defaultRules, downPitchesYesterday: 99 });
    const repo = new PostgresRepository(pool);
    const entries = await scoreRange(repo, {
      clubId: CLUB_TEAM_ID,
      from,
      to,
      rules: changed,
    });
    await upsertScorecard(pool, entries);
    const after = await pool.query<{ verdict: string; outcome: string }>(
      `SELECT verdict, outcome FROM scorecard_entries
       WHERE game_pk = 5001 AND person_id = 101 AND rules_hash = $1`,
      [hash],
    );
    expect(after.rows).toEqual(before.rows);
    const hashes = await pool.query<{ n: number }>(
      `SELECT count(DISTINCT rules_hash)::int AS n FROM scorecard_entries
       WHERE game_pk = 5001 AND person_id = 101`,
    );
    expect(hashes.rows[0]?.n).toBe(2);
    expect(rulesHash(changed)).not.toBe(hash);
  });
});
