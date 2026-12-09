import { readFileSync } from "node:fs";
import path from "node:path";
import type pg from "pg";
import { migrate } from "../db/migrate.js";
import { isRecord } from "../json.js";
import { migrationsDir, repoRoot } from "../paths.js";

const HOME_PROBABLE_ID = 10;
const AWAY_PROBABLE_ID = 11;

type SeedAppearance = {
  id: number;
  gamePk: number;
  date: string;
  pitches: number | null;
  battersFaced: number | null;
  isStarter: boolean;
};

type SeedPitcher = {
  personId: number;
  name: string;
  onActiveRoster: boolean;
  seasonAppearances: number;
  appearances: SeedAppearance[];
};

type SeedHeaderGame = {
  gamePk: number;
  status: string;
  doubleheaderFlag: string;
  startTimeUtc: string | null;
  venueName: string | null;
  homeTeamId: number;
  awayTeamId: number;
  homeProbable: string | null;
  awayProbable: string | null;
};

export async function seedDesk(pool: pg.Pool): Promise<void> {
  await migrate(pool, "up", migrationsDir());
  const board = readBoard(path.join(repoRoot(), "fixtures/board.json"));
  const header = readHeader(path.join(repoRoot(), "fixtures/gameday.json"));
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(
      "TRUNCATE pitches, roster_stints, roster_snapshots, appearances, games, ingest_runs, people, teams RESTART IDENTITY CASCADE",
    );
    await client.query(
      `INSERT INTO teams (id, abbreviation, league, division) VALUES
       (1, 'HOM', 'AL', 'ALE'),
       (2, 'AWY', 'AL', 'ALE')`,
    );
    await insertPerson(client, HOME_PROBABLE_ID, "Home Starter");
    await insertPerson(client, AWAY_PROBABLE_ID, "Away Starter");
    for (const pitcher of board.pitchers) {
      await insertPerson(client, pitcher.personId, pitcher.name);
    }
    const games = new Map<number, SeedHeaderGame & { officialDate: string }>();
    for (const [date, rows] of Object.entries(header.dates)) {
      for (const row of rows) {
        games.set(row.gamePk, { ...row, officialDate: date });
      }
    }
    for (const pitcher of board.pitchers) {
      for (const appearance of pitcher.appearances) {
        if (!games.has(appearance.gamePk)) {
          games.set(appearance.gamePk, {
            gamePk: appearance.gamePk,
            status: "Final",
            doubleheaderFlag: "N",
            startTimeUtc: `${appearance.date}T23:00:00.000Z`,
            venueName: null,
            homeTeamId: 1,
            awayTeamId: 2,
            homeProbable: null,
            awayProbable: null,
            officialDate: appearance.date,
          });
        }
      }
    }
    for (const game of games.values()) {
      await client.query(
        `INSERT INTO games (
           game_pk, official_date, season, game_type, home_team_id, away_team_id,
           start_time_utc, venue_id, venue_name, home_probable_id, away_probable_id,
           status, doubleheader_flag, resumed_from_pk
         ) VALUES ($1,$2,2024,'R',$3,$4,$5,500,$6,$7,$8,$9,$10,NULL)`,
        [
          game.gamePk,
          game.officialDate,
          game.homeTeamId,
          game.awayTeamId,
          game.startTimeUtc,
          game.venueName,
          probableId(game.homeProbable),
          probableId(game.awayProbable),
          game.status,
          game.doubleheaderFlag,
        ],
      );
    }
    let extraGame = 9000;
    let extraAppearance = 1000;
    for (const pitcher of board.pitchers) {
      for (const appearance of pitcher.appearances) {
        await insertAppearance(client, pitcher.personId, appearance);
      }
      const deficit = pitcher.seasonAppearances - pitcher.appearances.length;
      for (let index = 0; index < deficit; index += 1) {
        const date = shiftDate("2024-04-01", extraGame);
        const gamePk = extraGame;
        extraGame += 1;
        await client.query(
          `INSERT INTO games (
             game_pk, official_date, season, game_type, home_team_id, away_team_id,
             start_time_utc, venue_id, venue_name, home_probable_id, away_probable_id,
             status, doubleheader_flag, resumed_from_pk
           ) VALUES ($1,$2,2024,'R',1,2,$3,500,NULL,NULL,NULL,'Final','N',NULL)`,
          [gamePk, date, `${date}T17:00:00.000Z`],
        );
        await insertAppearance(client, pitcher.personId, {
          id: extraAppearance,
          gamePk,
          date,
          pitches: 0,
          battersFaced: 0,
          isStarter: false,
        });
        extraAppearance += 1;
      }
      if (pitcher.onActiveRoster) {
        await client.query(
          `INSERT INTO roster_stints (
             person_id, team_id, from_date, to_date, roster_type, position, status_code, status_description
           ) VALUES ($1, 1, '2024-03-01', NULL, 'active', 'P', 'A', 'Active')`,
          [pitcher.personId],
        );
      }
    }
    await client.query(
      `INSERT INTO ingest_runs (kind, from_date, to_date, finished_at, ok)
       VALUES ($1, $2, $2, $3, true)`,
      [board.dataVersion, board.asOf, board.generatedAt],
    );
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

function probableId(name: string | null): number | null {
  if (name === "Home Starter") {
    return HOME_PROBABLE_ID;
  }
  if (name === "Away Starter") {
    return AWAY_PROBABLE_ID;
  }
  return null;
}

async function insertPerson(client: pg.PoolClient, id: number, name: string): Promise<void> {
  await client.query(
    `INSERT INTO people (id, full_name, bats, throws, primary_position, debut)
     VALUES ($1, $2, 'R', 'R', 'P', '2023-04-01')
     ON CONFLICT (id) DO UPDATE SET full_name = EXCLUDED.full_name`,
    [id, name],
  );
}

async function insertAppearance(
  client: pg.PoolClient,
  personId: number,
  appearance: SeedAppearance,
): Promise<void> {
  await client.query(
    `INSERT INTO appearances (
       id, game_pk, person_id, team_id, sequence, is_starter, innings,
       batters_faced, pitches, runs, earned_runs
     ) VALUES ($1,$2,$3,1,1,$4,'1.0',$5,$6,0,0)`,
    [
      appearance.id,
      appearance.gamePk,
      personId,
      appearance.isStarter,
      appearance.battersFaced,
      appearance.pitches,
    ],
  );
}

function shiftDate(iso: string, salt: number): string {
  const utc = new Date(`${iso}T00:00:00Z`);
  utc.setUTCDate(utc.getUTCDate() + (salt % 20));
  return utc.toISOString().slice(0, 10);
}

function readBoard(filePath: string): {
  dataVersion: string;
  generatedAt: string;
  asOf: string;
  pitchers: SeedPitcher[];
} {
  const parsed: unknown = JSON.parse(readFileSync(filePath, "utf8"));
  if (!isRecord(parsed) || !Array.isArray(parsed.pitchers)) {
    throw new Error("board fixture must list pitchers");
  }
  if (typeof parsed.dataVersion !== "string" || typeof parsed.generatedAt !== "string") {
    throw new Error("board fixture is missing dataVersion or generatedAt");
  }
  if (typeof parsed.asOf !== "string") {
    throw new Error("board fixture is missing asOf");
  }
  return {
    dataVersion: parsed.dataVersion,
    generatedAt: parsed.generatedAt,
    asOf: parsed.asOf,
    pitchers: parsed.pitchers.map(readPitcher),
  };
}

function readPitcher(value: unknown): SeedPitcher {
  if (!isRecord(value) || typeof value.personId !== "number" || typeof value.name !== "string") {
    throw new Error("board pitcher is missing personId or name");
  }
  if (typeof value.onActiveRoster !== "boolean" || typeof value.seasonAppearances !== "number") {
    throw new Error(`board pitcher ${value.personId} is missing roster or season count`);
  }
  if (!Array.isArray(value.appearances)) {
    throw new Error(`board pitcher ${value.personId} appearances must be a list`);
  }
  return {
    personId: value.personId,
    name: value.name,
    onActiveRoster: value.onActiveRoster,
    seasonAppearances: value.seasonAppearances,
    appearances: value.appearances.map(readAppearance),
  };
}

function readAppearance(value: unknown): SeedAppearance {
  if (!isRecord(value) || typeof value.id !== "number" || typeof value.gamePk !== "number") {
    throw new Error("board appearance is missing id or gamePk");
  }
  if (typeof value.date !== "string" || typeof value.isStarter !== "boolean") {
    throw new Error(`appearance ${value.id} is missing date or isStarter`);
  }
  return {
    id: value.id,
    gamePk: value.gamePk,
    date: value.date,
    pitches: value.pitches === null ? null : requireNumber(value.pitches, "pitches"),
    battersFaced:
      value.battersFaced === null ? null : requireNumber(value.battersFaced, "battersFaced"),
    isStarter: value.isStarter,
  };
}

function readHeader(filePath: string): { dates: Record<string, SeedHeaderGame[]> } {
  const parsed: unknown = JSON.parse(readFileSync(filePath, "utf8"));
  if (!isRecord(parsed) || !isRecord(parsed.dates)) {
    throw new Error("gameday fixture is missing dates");
  }
  const dates: Record<string, SeedHeaderGame[]> = {};
  for (const [date, games] of Object.entries(parsed.dates)) {
    if (!Array.isArray(games)) {
      throw new Error(`gameday ${date} must be a list`);
    }
    dates[date] = games.map(readHeaderGame);
  }
  return { dates };
}

function readHeaderGame(value: unknown): SeedHeaderGame {
  if (!isRecord(value) || typeof value.gamePk !== "number") {
    throw new Error("gameday game is missing gamePk");
  }
  return {
    gamePk: value.gamePk,
    status: requireText(value.status, "status"),
    doubleheaderFlag: requireText(value.doubleheaderFlag, "doubleheaderFlag"),
    startTimeUtc: value.startTimeUtc === null ? null : requireText(value.startTimeUtc, "start"),
    venueName: value.venueName === null ? null : requireText(value.venueName, "venueName"),
    homeTeamId: requireNumber(value.homeTeamId, "homeTeamId"),
    awayTeamId: requireNumber(value.awayTeamId, "awayTeamId"),
    homeProbable: value.homeProbable === null ? null : requireText(value.homeProbable, "home"),
    awayProbable: value.awayProbable === null ? null : requireText(value.awayProbable, "away"),
  };
}

function requireText(value: unknown, label: string): string {
  if (typeof value !== "string") {
    throw new Error(`gameday ${label} must be text`);
  }
  return value;
}

function requireNumber(value: unknown, label: string): number {
  if (typeof value !== "number") {
    throw new Error(`gameday ${label} must be a number`);
  }
  return value;
}
