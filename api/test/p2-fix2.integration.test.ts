import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPool } from "../src/db/client.js";
import { migrate } from "../src/db/migrate.js";
import { migrationsDir } from "../src/paths.js";
import { PostgresRepository } from "../src/repository/postgres.js";
import { PostgresWriter } from "../src/repository/postgres-writer.js";
import type { IngestBatch } from "../src/repository/writer.js";

const databaseUrl =
  process.env.TEST_DATABASE_URL ??
  process.env.DATABASE_URL ??
  "postgresql://dugout:dugout@127.0.0.1:5432/dugout";

const team = { id: 10, abbreviation: "AAA", league: "AL", division: "ALE" };

function person(id: number) {
  return {
    id,
    fullName: `Person ${id}`,
    bats: null,
    throws: null,
    primaryPosition: "P" as const,
    debut: null,
  };
}

function batch(ids: number[]): IngestBatch {
  return {
    teams: [team],
    people: ids.map(person),
    games: [],
    appearances: [],
    pitches: [],
    plateAppearances: [],
    gamesWithKnownPitches: [],
  };
}

describe("p2.2 repository bounds", () => {
  let pool: pg.Pool;

  beforeAll(async () => {
    pool = createPool(databaseUrl);
    await migrate(pool, "up", migrationsDir());
  });

  afterAll(async () => {
    await pool.end();
  });

  async function reset(): Promise<void> {
    await pool.query(
      "TRUNCATE pitches, roster_stints, roster_snapshots, appearances, games, ingest_runs, people, teams RESTART IDENTITY CASCADE",
    );
  }

  it("does not deadlock 20 opposite-order write batches", async () => {
    await reset();
    const writer = new PostgresWriter(pool);
    const forward = Array.from({ length: 20 }, (_, index) => 800 + index);
    const reverse = [...forward].reverse();
    for (let attempt = 0; attempt < 20; attempt += 1) {
      await Promise.all([writer.writeBatch(batch(forward)), writer.writeBatch(batch(reverse))]);
    }
    const rows = await pool.query<{ n: number }>("SELECT count(*)::int AS n FROM people");
    expect(rows.rows[0]?.n).toBe(forward.length);
  }, 30000);

  it("lists appearances only through the as-of date", async () => {
    await reset();
    await pool.query(
      `INSERT INTO teams (id, abbreviation, league, division) VALUES (1, 'HOM', 'AL', 'ALE')`,
    );
    await pool.query(`INSERT INTO people (id, full_name) VALUES (9, 'Future')`);
    await pool.query(
      `INSERT INTO games (game_pk, official_date, season, game_type, home_team_id, away_team_id, status, doubleheader_flag)
       VALUES (1, '2024-06-18', 2024, 'R', 1, 1, 'Final', 'N'),
              (2, '2024-06-20', 2024, 'R', 1, 1, 'Scheduled', 'N')`,
    );
    await pool.query(
      `INSERT INTO appearances (id, game_pk, person_id, team_id, sequence, is_starter, pitches, batters_faced)
       VALUES (1, 1, 9, 1, 1, true, 10, 3),
              (2, 2, 9, 1, 1, true, 80, 20)`,
    );
    const repo = new PostgresRepository(pool);
    const through = await repo.listPersonAppearances([9], "2024-06-18");
    expect(through.map((row) => row.id)).toEqual([1]);
  });
});
