import { execFileSync } from "node:child_process";
import path from "node:path";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPool } from "../src/db/client.js";
import { migrate } from "../src/db/migrate.js";
import type { RosterSnapshot } from "../src/ingest/stints.js";
import { migrationsDir, repoRoot } from "../src/paths.js";
import { PostgresWriter } from "../src/repository/postgres-writer.js";
import type { IngestBatch } from "../src/repository/writer.js";

const databaseUrl =
  process.env.TEST_DATABASE_URL ??
  process.env.DATABASE_URL ??
  "postgresql://dugout:dugout@127.0.0.1:5432/dugout";

const team = { id: 10, abbreviation: "AAA", league: "AL", division: "ALE" };
const other = { id: 20, abbreviation: "BBB", league: "AL", division: "ALE" };
const person = {
  id: 1,
  fullName: "P One",
  bats: null,
  throws: null,
  primaryPosition: "P",
  debut: null,
};
const player = {
  personId: 1,
  position: "P",
  statusCode: "A",
  statusDescription: "Active",
};

function snapshot(date: string, teamId: number, players: (typeof player)[]): RosterSnapshot {
  return { teamId, rosterType: "active", date, players };
}

describe("p1 fixes", () => {
  let pool: pg.Pool;
  let writer: PostgresWriter;

  beforeAll(async () => {
    pool = createPool(databaseUrl);
    await migrate(pool, "up", migrationsDir());
    writer = new PostgresWriter(pool);
  });

  afterAll(async () => {
    await pool.end();
  });

  async function reset(): Promise<void> {
    await pool.query(
      "TRUNCATE pitches, roster_stints, appearances, games, people, teams RESTART IDENTITY CASCADE",
    );
  }

  async function sync(date: string, teamId: number, players: (typeof player)[]): Promise<void> {
    await writer.syncRoster({
      team: teamId === 10 ? team : other,
      people: players.length > 0 ? [person] : [],
      snapshot: snapshot(date, teamId, players),
    });
  }

  async function stintRows(): Promise<
    { team_id: number; from_date: string; to_date: string | null }[]
  > {
    const result = await pool.query<{ team_id: number; from_date: string; to_date: string | null }>(
      `SELECT team_id, to_char(from_date, 'YYYY-MM-DD') AS from_date,
              to_char(to_date, 'YYYY-MM-DD') AS to_date
       FROM roster_stints
       WHERE person_id = 1 AND roster_type = 'active'
       ORDER BY from_date, team_id`,
    );
    return result.rows;
  }

  it("replays the same snapshots without overlapping stints, in either order", async () => {
    await reset();
    await sync("2024-06-01", 10, [player]);
    await sync("2024-06-02", 10, []);
    await sync("2024-06-01", 10, [player]);
    await sync("2024-06-02", 10, []);
    const replayed = await stintRows();
    expect(replayed).toEqual([{ team_id: 10, from_date: "2024-06-01", to_date: "2024-06-01" }]);

    await reset();
    await sync("2024-06-02", 10, []);
    await sync("2024-06-01", 10, [player]);
    expect(await stintRows()).toEqual(replayed);
  });

  it("rejects overlapping stints in the database", async () => {
    await reset();
    await pool.query(
      "INSERT INTO teams (id, abbreviation, league, division) VALUES (10, 'AAA', 'AL', 'ALE')",
    );
    await pool.query("INSERT INTO people (id, full_name) VALUES (1, 'P One')");
    await pool.query(
      `INSERT INTO roster_stints (person_id, team_id, from_date, to_date, roster_type, position)
       VALUES (1, 10, '2024-06-01', NULL, 'active', 'P')`,
    );
    await expect(
      pool.query(
        `INSERT INTO roster_stints (person_id, team_id, from_date, to_date, roster_type, position)
         VALUES (1, 10, '2024-06-01', '2024-06-01', 'active', 'P')`,
      ),
    ).rejects.toThrow();
  });

  it("skips a pitch with no appearance and still commits the other game", async () => {
    await reset();
    const batch: IngestBatch = {
      teams: [team, other],
      people: [person],
      games: [game(1001, 10, 20), game(1002, 20, 10)],
      appearances: [
        {
          gamePk: 1001,
          personId: 1,
          teamId: 10,
          sequence: 1,
          isStarter: true,
          innings: "1.0",
          battersFaced: 3,
          pitches: 10,
          runs: 0,
          earnedRuns: 0,
        },
      ],
      pitches: [pitch(1001, 1, 1), pitch(1002, 1, 1)],
      plateAppearances: [],
      gamesWithKnownPitches: [1001, 1002],
    };
    const result = await writer.writeBatch(batch);
    expect(result.pitchesUnmatched).toBe(1);
    const games = await pool.query<{ game_pk: number }>(
      "SELECT game_pk FROM games ORDER BY game_pk",
    );
    expect(games.rows.map((row) => Number(row.game_pk))).toEqual([1001, 1002]);
    const pitches = await pool.query("SELECT count(*)::int AS n FROM pitches");
    expect(pitches.rows[0]?.n).toBe(1);
  });

  it("fails integrity against a loaded game that does not have two teams", async () => {
    await reset();
    await pool.query(
      "INSERT INTO teams (id, abbreviation, league, division) VALUES (1, 'HOM', 'AL', 'ALE')",
    );
    await pool.query(
      `INSERT INTO games (
         game_pk, official_date, season, game_type, home_team_id, away_team_id, status, doubleheader_flag
       ) VALUES (4242, '2024-06-30', 2024, 'R', 1, 1, 'Final', 'N')`,
    );
    let status = 0;
    let stdout = "";
    try {
      stdout = execFileSync("tsx", ["src/cli/integrity.ts"], {
        cwd: path.join(repoRoot(), "api"),
        encoding: "utf8",
        env: { ...process.env, DATABASE_URL: databaseUrl },
      });
    } catch (error) {
      const failed = error as { status?: number; stdout?: string };
      status = failed.status ?? 1;
      stdout = failed.stdout ?? "";
    } finally {
      await pool.query("DELETE FROM games WHERE game_pk = 4242");
    }
    expect(status).toBe(1);
    expect(stdout).toContain("game does not have two teams");
  });

  it("rejects a negative pitch count", async () => {
    await reset();
    await pool.query(
      "INSERT INTO teams (id, abbreviation, league, division) VALUES (10, 'AAA', 'AL', 'ALE'), (20, 'BBB', 'AL', 'ALE')",
    );
    await pool.query("INSERT INTO people (id, full_name) VALUES (1, 'P One')");
    await pool.query(
      `INSERT INTO games (
         game_pk, official_date, season, game_type, home_team_id, away_team_id, status, doubleheader_flag
       ) VALUES (1001, '2024-06-30', 2024, 'R', 10, 20, 'Final', 'N')`,
    );
    await pool.query(
      `INSERT INTO appearances (game_pk, person_id, team_id, sequence, is_starter, pitches)
       VALUES (1001, 1, 10, 1, true, 10)`,
    );
    await expect(
      pool.query(`UPDATE appearances SET pitches = -1 WHERE game_pk = 1001 AND person_id = 1`),
    ).rejects.toThrow();
  });
});

function game(
  gamePk: number,
  homeTeamId: number,
  awayTeamId: number,
): IngestBatch["games"][number] {
  return {
    gamePk,
    officialDate: "2024-06-30",
    season: 2024,
    gameType: "R",
    homeTeamId,
    awayTeamId,
    startTimeUtc: null,
    venueId: null,
    venueName: null,
    homeProbableId: null,
    awayProbableId: null,
    status: "Final",
    doubleheaderFlag: "N",
    resumedFromPk: null,
  };
}

function pitch(
  gamePk: number,
  personId: number,
  pitchNumber: number,
): IngestBatch["pitches"][number] {
  return {
    gamePk,
    personId,
    pitchNumber,
    isPitch: true,
    pitchType: "FF",
    velocity: "90.0",
    spinRate: null,
    zone: null,
    result: null,
    balls: 0,
    strikes: 0,
  };
}
