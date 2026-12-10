import { readFileSync } from "node:fs";
import http from "node:http";
import path from "node:path";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPool, mapDatabaseError } from "../src/db/client.js";
import { migrate } from "../src/db/migrate.js";
import { readDataset } from "../src/fixtures/dataset.js";
import { migrationsDir, repoRoot } from "../src/paths.js";
import { PostgresRepository } from "../src/repository/postgres.js";
import { buildHttpServer } from "../src/server.js";
import { assertSampleReads } from "./sample-reads.js";

const databaseUrl =
  process.env.TEST_DATABASE_URL ??
  process.env.DATABASE_URL ??
  "postgresql://dugout:dugout@127.0.0.1:5432/dugout";

const P0_TABLES = [
  "teams",
  "people",
  "games",
  "appearances",
  "roster_stints",
  "pitches",
  "ingest_runs",
];

let pool: pg.Pool;

async function tableNames(): Promise<string[]> {
  const result = await pool.query<{ table_name: string }>(
    `SELECT table_name FROM information_schema.tables
     WHERE table_schema = 'public' AND table_type = 'BASE TABLE'`,
  );
  return result.rows.map((row) => row.table_name);
}

function listen(server: http.Server): Promise<number> {
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      resolve(typeof address === "object" && address ? address.port : 0);
    });
  });
}

function get(url: string): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    http
      .get(url, (response) => {
        const chunks: Buffer[] = [];
        response.on("data", (chunk: Buffer) => chunks.push(chunk));
        response.on("end", () => {
          resolve({
            status: response.statusCode ?? 0,
            body: Buffer.concat(chunks).toString("utf8"),
          });
        });
      })
      .on("error", reject);
  });
}

describe("postgres", () => {
  beforeAll(async () => {
    pool = createPool(databaseUrl);
    await migrate(pool, "up", migrationsDir());
  });

  afterAll(async () => {
    await pool.end();
  });

  it("applies, rolls back, and applies again", async () => {
    await migrate(pool, "up", migrationsDir());
    await migrate(pool, "down", migrationsDir());
    const afterDown = await tableNames();
    for (const name of P0_TABLES) {
      expect(afterDown).not.toContain(name);
    }
    expect(afterDown).toContain("schema_migrations");
    await migrate(pool, "up", migrationsDir());
    const afterUp = await tableNames();
    for (const name of P0_TABLES) {
      expect(afterUp).toContain(name);
    }
    const indexes = await pool.query<{ indexname: string }>(
      "SELECT indexname FROM pg_indexes WHERE schemaname = 'public'",
    );
    const names = indexes.rows.map((row) => row.indexname);
    expect(names).toEqual(
      expect.arrayContaining([
        "games_official_date_idx",
        "appearances_game_person_unique",
        "roster_stints_team_from_idx",
      ]),
    );
    expect(names).not.toContain("scorecard_entries_as_of_date_idx");
    const columns = await pool.query<{ column_name: string }>(
      `SELECT column_name FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'roster_stints'`,
    );
    expect(columns.rows.map((row) => row.column_name)).toEqual(
      expect.arrayContaining(["status_code", "status_description"]),
    );
  });

  it("serves the same reads as the fixture repository", async () => {
    const data = readDataset(path.join(repoRoot(), "fixtures"));
    await pool.query(
      "TRUNCATE pitches, roster_stints, appearances, games, people, teams RESTART IDENTITY CASCADE",
    );
    for (const team of data.teams) {
      await pool.query(
        "INSERT INTO teams (id, abbreviation, league, division) VALUES ($1, $2, $3, $4)",
        [team.id, team.abbreviation, team.league, team.division],
      );
    }
    for (const person of data.people) {
      await pool.query(
        `INSERT INTO people (id, full_name, bats, throws, primary_position, debut)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [
          person.id,
          person.fullName,
          person.bats,
          person.throws,
          person.primaryPosition,
          person.debut,
        ],
      );
    }
    for (const game of data.games) {
      await pool.query(
        `INSERT INTO games (
           game_pk, official_date, season, game_type, home_team_id, away_team_id,
           start_time_utc, venue_id, status, doubleheader_flag, resumed_from_pk
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
        [
          game.gamePk,
          game.officialDate,
          game.season,
          game.gameType,
          game.homeTeamId,
          game.awayTeamId,
          game.startTimeUtc,
          game.venueId,
          game.status,
          game.doubleheaderFlag,
          game.resumedFromPk,
        ],
      );
    }
    for (const row of data.appearances) {
      await pool.query(
        `INSERT INTO appearances (
           id, game_pk, person_id, team_id, sequence, is_starter, innings,
           batters_faced, pitches, runs, earned_runs
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
        [
          row.id,
          row.gamePk,
          row.personId,
          row.teamId,
          row.sequence,
          row.isStarter,
          row.innings,
          row.battersFaced,
          row.pitches,
          row.runs,
          row.earnedRuns,
        ],
      );
    }
    for (const row of data.rosterStints) {
      await pool.query(
        `INSERT INTO roster_stints (
           id, person_id, team_id, from_date, to_date, roster_type, position
         ) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        [row.id, row.personId, row.teamId, row.fromDate, row.toDate, row.rosterType, row.position],
      );
    }
    for (const row of data.pitches) {
      await pool.query(
        `INSERT INTO pitches (
           appearance_id, pitch_number, is_pitch, pitch_type, velocity, spin_rate,
           zone, result, balls, strikes
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
        [
          row.appearanceId,
          row.pitchNumber,
          row.isPitch,
          row.pitchType,
          row.velocity,
          row.spinRate,
          row.zone,
          row.result,
          row.balls,
          row.strikes,
        ],
      );
    }

    const repo = new PostgresRepository(pool);
    await assertSampleReads(repo);
    expect(await repo.dataVersion()).toBe("2024-06-30");
  });

  it("rejects a season outside 2023-2025", async () => {
    await expect(
      pool.query(
        `INSERT INTO games (
           game_pk, official_date, season, game_type, home_team_id, away_team_id,
           status, doubleheader_flag
         ) VALUES (9, '2015-06-01', 2015, 'R', 1, 2, 'Final', 'N')`,
      ),
    ).rejects.toMatchObject({ code: "23514" });
    const sql = readFileSync(path.join(repoRoot(), "db", "migrations", "0001_init.up.sql"), "utf8");
    expect(sql).toContain("CHECK (season BETWEEN 2023 AND 2025)");
  });

  it("answers /healthz when the database is up and when it is down", async () => {
    const up = buildHttpServer(new PostgresRepository(pool));
    const upPort = await listen(up);
    const healthy = await get(`http://127.0.0.1:${upPort}/healthz`);
    expect(healthy.status).toBe(200);
    expect(JSON.parse(healthy.body)).toEqual({ status: "ok" });
    up.close();

    const badPool = createPool("postgresql://dugout:dugout@127.0.0.1:1/dugout", {
      connectionTimeoutMs: 300,
    });
    const down = buildHttpServer(new PostgresRepository(badPool));
    const downPort = await listen(down);
    const unhealthy = await get(`http://127.0.0.1:${downPort}/healthz`);
    expect(unhealthy.status).toBe(503);
    expect(JSON.parse(unhealthy.body)).toEqual({ status: "down" });
    down.close();
    await badPool.end();
  });

  it("does not send an impossible date to Postgres", async () => {
    const repo = new PostgresRepository(pool);
    await expect(repo.listTeamGames(1, "2024-02-31", "2024-02-31")).resolves.toEqual([]);
    await expect(repo.listPersonAppearances([1], "2024-02-31")).resolves.toEqual([]);
    await expect(
      repo.listSplits({ personIds: [1], role: "pitcher", beforeDate: "2024-02-31" }),
    ).resolves.toEqual([]);
  });

  it("maps a statement timeout", async () => {
    expect(() => mapDatabaseError({ code: "57014" })).toThrow(
      expect.objectContaining({ extensions: { code: "STATEMENT_TIMEOUT" } }),
    );
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SET LOCAL statement_timeout = 200");
      await expect(client.query("SELECT pg_sleep(1)")).rejects.toMatchObject({
        code: "57014",
      });
    } finally {
      await client.query("ROLLBACK");
      client.release();
    }
  });
});
