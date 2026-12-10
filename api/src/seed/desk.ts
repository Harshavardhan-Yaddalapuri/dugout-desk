import { readFileSync } from "node:fs";
import path from "node:path";
import type pg from "pg";
import { upsertConstraints } from "../constraints/load.js";
import { refreshBoardView } from "../db/board-view.js";
import { migrate } from "../db/migrate.js";
import { optionState } from "../domain/option.js";
import type { BattedSide, StoredPlateAppearance } from "../domain/plate.js";
import type { Appearance, Game, Person, Pitch, RosterStint, Team } from "../domain/types.js";
import { isRecord } from "../json.js";
import { migrationsDir, repoRoot } from "../paths.js";
import { parseConstraints } from "../rules/constraint.js";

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

export type DeskCard = {
  dataVersion: string;
  generatedAt: string;
  asOf: string;
  teams: Team[];
  people: Person[];
  games: Game[];
  appearances: Appearance[];
  rosterStints: RosterStint[];
  plateAppearances: StoredPlateAppearance[];
  pitches: Pitch[];
};

export function buildDeskCard(): DeskCard {
  const board = readBoard(path.join(repoRoot(), "fixtures/board.json"));
  const header = readHeader(path.join(repoRoot(), "fixtures/gameday.json"));
  const scorecard = readScorecard(path.join(repoRoot(), "fixtures/scorecard.json"));
  const games = new Map<number, Game>();
  for (const [date, rows] of Object.entries(header.dates)) {
    for (const row of rows) {
      games.set(row.gamePk, toGame(row, date));
    }
  }
  const appearances: Appearance[] = [];
  const rosterStints: RosterStint[] = [];
  let extraGame = 9000;
  let extraAppearance = 1000;
  let stintId = 1;
  for (const pitcher of board.pitchers) {
    for (const appearance of pitcher.appearances) {
      if (!games.has(appearance.gamePk)) {
        games.set(
          appearance.gamePk,
          toGame(
            {
              gamePk: appearance.gamePk,
              status: "Final",
              doubleheaderFlag: "N",
              startTimeUtc: `${appearance.date}T23:00:00.000Z`,
              venueName: null,
              homeTeamId: 1,
              awayTeamId: 2,
              homeProbable: null,
              awayProbable: null,
            },
            appearance.date,
          ),
        );
      }
      appearances.push(toAppearance(pitcher.personId, appearance));
    }
    const deficit = pitcher.seasonAppearances - pitcher.appearances.length;
    for (let index = 0; index < deficit; index += 1) {
      const date = shiftDate("2024-04-01", extraGame);
      const gamePk = extraGame;
      extraGame += 1;
      games.set(
        gamePk,
        toGame(
          {
            gamePk,
            status: "Final",
            doubleheaderFlag: "N",
            startTimeUtc: `${date}T17:00:00.000Z`,
            venueName: null,
            homeTeamId: 1,
            awayTeamId: 2,
            homeProbable: null,
            awayProbable: null,
          },
          date,
          true,
        ),
      );
      appearances.push(
        toAppearance(pitcher.personId, {
          id: extraAppearance,
          gamePk,
          date,
          pitches: 0,
          battersFaced: 0,
          isStarter: false,
        }),
      );
      extraAppearance += 1;
    }
    if (pitcher.onActiveRoster) {
      rosterStints.push({
        id: stintId,
        personId: pitcher.personId,
        teamId: 1,
        fromDate: "2024-03-01",
        toDate: null,
        rosterType: "active",
        position: "P",
        statusCode: "A",
        statusDescription: "Active",
        optionState: optionState("A"),
      });
      stintId += 1;
    }
  }
  for (const game of scorecard.games) {
    games.set(
      game.gamePk,
      toGame(
        {
          gamePk: game.gamePk,
          status: game.status,
          doubleheaderFlag: game.doubleheaderFlag,
          startTimeUtc: game.startTimeUtc,
          venueName: null,
          homeTeamId: 1,
          awayTeamId: 2,
          homeProbable: null,
          awayProbable: null,
        },
        game.date,
      ),
    );
  }
  for (const row of scorecard.appearances) {
    const game = scorecard.games.find((item) => item.gamePk === row.gamePk);
    if (!game) {
      throw new Error(`scorecard appearance ${row.id} has no game`);
    }
    appearances.push(
      toAppearance(row.personId, {
        id: row.id,
        gamePk: row.gamePk,
        date: game.date,
        pitches: row.pitches,
        battersFaced: row.battersFaced,
        isStarter: row.isStarter,
      }),
    );
  }
  for (const person of scorecard.people) {
    rosterStints.push({
      id: stintId,
      personId: person.personId,
      teamId: 1,
      fromDate: person.from,
      toDate: person.to,
      rosterType: "active",
      position: "P",
      statusCode: "A",
      statusDescription: "Active",
      optionState: optionState("A"),
    });
    stintId += 1;
  }
  return {
    dataVersion: board.dataVersion,
    generatedAt: board.generatedAt,
    asOf: board.asOf,
    teams: [
      { id: 1, abbreviation: "HOM", league: "AL", division: "ALE" },
      { id: 2, abbreviation: "AWY", league: "AL", division: "ALE" },
    ],
    games: [...games.values(), matchupGame(), priorGame()],
    appearances,
    rosterStints: [...rosterStints, ...hitterStints(), ...realityStints()],
    plateAppearances: matchupPlates(),
    pitches: [],
    people: [
      namedPerson(HOME_PROBABLE_ID, "Home Starter"),
      namedPerson(AWAY_PROBABLE_ID, "Away Starter"),
      ...board.pitchers.map((pitcher) => namedPerson(pitcher.personId, pitcher.name)),
      ...scorecard.people.map((person) => namedPerson(person.personId, person.name)),
      ...hitterPeople(),
      ...realityPeople(),
    ].map((person) => (person.id === 3 ? { ...person, throws: "L" as const } : person)),
  };
}

export async function seedDesk(pool: pg.Pool): Promise<void> {
  await migrate(pool, "up", migrationsDir());
  const card = buildDeskCard();
  const client = await pool.connect();
  try {
    await client.query(
      `SELECT pg_terminate_backend(pid)
       FROM pg_stat_activity
       WHERE datname = current_database()
         AND pid <> pg_backend_pid()
         AND state = 'idle in transaction'
         AND application_name = 'dugout-desk'`,
    );
    await client.query("BEGIN");
    await client.query("SET LOCAL lock_timeout = '1500ms'");
    await client.query(
      "TRUNCATE pitches, roster_stints, roster_snapshots, appearances, games, ingest_runs, alerts, errors, request_metrics, events, people, teams RESTART IDENTITY CASCADE",
    );
    for (const team of card.teams) {
      await client.query(
        `INSERT INTO teams (id, abbreviation, league, division) VALUES ($1, $2, $3, $4)`,
        [team.id, team.abbreviation, team.league, team.division],
      );
    }
    for (const person of card.people) {
      await insertPerson(client, person);
    }
    for (const game of card.games) {
      await client.query(
        `INSERT INTO games (
           game_pk, official_date, season, game_type, home_team_id, away_team_id,
           start_time_utc, venue_id, venue_name, home_probable_id, away_probable_id,
           status, doubleheader_flag, resumed_from_pk, confidence_padding
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,NULL,$14)`,
        [
          game.gamePk,
          game.officialDate,
          game.season,
          game.gameType,
          game.homeTeamId,
          game.awayTeamId,
          game.startTimeUtc,
          game.venueId,
          game.venueName,
          game.homeProbableId,
          game.awayProbableId,
          game.status,
          game.doubleheaderFlag,
          game.confidencePadding === true,
        ],
      );
    }
    for (const appearance of card.appearances) {
      await client.query(
        `INSERT INTO appearances (
           id, game_pk, person_id, team_id, sequence, is_starter, innings,
           batters_faced, pitches, runs, earned_runs
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
        [
          appearance.id,
          appearance.gamePk,
          appearance.personId,
          appearance.teamId,
          appearance.sequence,
          appearance.isStarter,
          appearance.innings,
          appearance.battersFaced,
          appearance.pitches,
          appearance.runs,
          appearance.earnedRuns,
        ],
      );
    }
    for (const plate of card.plateAppearances) {
      await client.query(
        `INSERT INTO plate_appearances (
           game_pk, at_bat_index, batter_id, pitcher_id, bat_side, pitch_hand,
           event_type, on_base, counts_in_obp
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
        [
          plate.gamePk,
          plate.atBatIndex,
          plate.batterId,
          plate.pitcherId,
          plate.batSide,
          plate.pitchHand,
          plate.eventType,
          plate.onBase,
          plate.countsInObp,
        ],
      );
    }
    for (const stint of card.rosterStints) {
      await client.query(
        `INSERT INTO roster_stints (
           person_id, team_id, from_date, to_date, roster_type, position, status_code, status_description
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [
          stint.personId,
          stint.teamId,
          stint.fromDate,
          stint.toDate,
          stint.rosterType,
          stint.position,
          stint.statusCode,
          stint.statusDescription,
        ],
      );
    }
    await client.query(
      `INSERT INTO ingest_runs (kind, from_date, to_date, finished_at, ok)
       VALUES ($1, $2, $2, $3, true)`,
      [card.dataVersion, card.asOf, card.generatedAt],
    );
    const constraintRows = parseConstraints(
      JSON.parse(readFileSync(path.join(repoRoot(), "fixtures/constraints.json"), "utf8")),
    );
    await upsertConstraints(client, constraintRows);
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
  await refreshBoardView(pool);
}

const HITTERS = [
  { id: 201, name: "Ivy" },
  { id: 202, name: "Jo" },
  { id: 203, name: "Kit" },
  { id: 204, name: "Len" },
] as const;

function realityPeople(): Person[] {
  return [
    namedPerson(42, "Rehab Arm"),
    namedPerson(80, "Ira"),
    namedPerson(81, "Omar"),
    namedPerson(82, "Ned"),
  ];
}

function realityStints(): RosterStint[] {
  const row = (
    id: number,
    personId: number,
    rosterType: string,
    statusCode: string | null,
    statusDescription: string | null,
  ): RosterStint => ({
    id,
    personId,
    teamId: 1,
    fromDate: "2024-06-01",
    toDate: null,
    rosterType,
    position: "P",
    statusCode,
    statusDescription,
    optionState: optionState(statusCode),
  });
  return [
    row(800, 80, "40Man", "D10", "Injured 10-Day"),
    row(801, 81, "minors", "RM", "Reassigned to Minors"),
    row(802, 82, "40Man", null, null),
  ];
}

function hitterPeople(): Person[] {
  return HITTERS.map((hitter) => ({
    id: hitter.id,
    fullName: hitter.name,
    bats: "R",
    throws: "R",
    primaryPosition: "OF",
    debut: "2023-04-01",
  }));
}

function hitterStints(): RosterStint[] {
  return HITTERS.map((hitter, index) => ({
    id: 500 + index,
    personId: hitter.id,
    teamId: 2,
    fromDate: "2024-04-01",
    toDate: null,
    rosterType: "active",
    position: "OF",
    statusCode: "A",
    statusDescription: "Active",
    optionState: optionState("A"),
  }));
}

function matchupGame(): Game {
  return {
    gamePk: 618,
    officialDate: "2024-06-18",
    season: 2024,
    gameType: "R",
    homeTeamId: 1,
    awayTeamId: 2,
    startTimeUtc: "2024-06-18T23:00:00.000Z",
    venueId: 500,
    venueName: "Home Park",
    homeProbableId: HOME_PROBABLE_ID,
    awayProbableId: AWAY_PROBABLE_ID,
    status: "Scheduled",
    doubleheaderFlag: "N",
    resumedFromPk: null,
  };
}

function priorGame(): Game {
  return {
    gamePk: 617,
    officialDate: "2024-06-01",
    season: 2024,
    gameType: "R",
    homeTeamId: 1,
    awayTeamId: 2,
    startTimeUtc: "2024-06-01T17:00:00.000Z",
    venueId: 500,
    venueName: "Home Park",
    homeProbableId: null,
    awayProbableId: null,
    status: "Final",
    doubleheaderFlag: "N",
    resumedFromPk: null,
  };
}

function matchupPlates(): StoredPlateAppearance[] {
  const rows: StoredPlateAppearance[] = [];
  let index = 1;
  const push = (batterId: number, hand: BattedSide, onBase: boolean, copies: number) => {
    for (let copy = 0; copy < copies; copy += 1) {
      rows.push({
        gamePk: 617,
        atBatIndex: index,
        batterId,
        pitcherId: hand === "L" ? 3 : 2,
        batSide: "R",
        pitchHand: hand,
        eventType: onBase ? "single" : "strikeout",
        onBase,
        countsInObp: true,
      });
      index += 1;
    }
  };
  push(201, "R", true, 16);
  push(201, "R", false, 24);
  push(202, "L", true, 10);
  push(203, "R", false, 5);
  return rows;
}

function namedPerson(id: number, name: string): Person {
  return {
    id,
    fullName: name,
    bats: "R",
    throws: "R",
    primaryPosition: "P",
    debut: "2023-04-01",
  };
}

function toGame(row: SeedHeaderGame, officialDate: string, confidencePadding = false): Game {
  return {
    gamePk: row.gamePk,
    officialDate,
    season: 2024,
    gameType: "R",
    homeTeamId: row.homeTeamId,
    awayTeamId: row.awayTeamId,
    startTimeUtc: row.startTimeUtc,
    venueId: 500,
    venueName: row.venueName,
    homeProbableId: probableId(row.homeProbable),
    awayProbableId: probableId(row.awayProbable),
    status: row.status,
    doubleheaderFlag: row.doubleheaderFlag,
    resumedFromPk: null,
    confidencePadding,
  };
}

function toAppearance(personId: number, appearance: SeedAppearance): Appearance {
  return {
    id: appearance.id,
    gamePk: appearance.gamePk,
    personId,
    teamId: 1,
    sequence: 1,
    isStarter: appearance.isStarter,
    innings: "1.0",
    battersFaced: appearance.battersFaced,
    pitches: appearance.pitches,
    runs: 0,
    earnedRuns: 0,
  };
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

async function insertPerson(client: pg.PoolClient, person: Person): Promise<void> {
  await client.query(
    `INSERT INTO people (id, full_name, bats, throws, primary_position, debut)
     VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (id) DO UPDATE SET full_name = EXCLUDED.full_name`,
    [person.id, person.fullName, person.bats, person.throws, person.primaryPosition, person.debut],
  );
}

function shiftDate(iso: string, salt: number): string {
  const utc = new Date(`${iso}T00:00:00Z`);
  utc.setUTCDate(utc.getUTCDate() + (salt % 20));
  return utc.toISOString().slice(0, 10);
}

type ScorecardFile = {
  people: { personId: number; name: string; from: string; to: string }[];
  games: {
    gamePk: number;
    date: string;
    status: string;
    doubleheaderFlag: string;
    startTimeUtc: string;
  }[];
  appearances: {
    id: number;
    personId: number;
    gamePk: number;
    pitches: number | null;
    battersFaced: number | null;
    isStarter: boolean;
  }[];
};

function readScorecard(filePath: string): ScorecardFile {
  const parsed: unknown = JSON.parse(readFileSync(filePath, "utf8"));
  if (!isRecord(parsed) || !Array.isArray(parsed.people) || !Array.isArray(parsed.games)) {
    throw new Error("scorecard fixture must list people and games");
  }
  if (!Array.isArray(parsed.appearances)) {
    throw new Error("scorecard fixture must list appearances");
  }
  return {
    people: parsed.people.map((value) => {
      if (
        !isRecord(value) ||
        typeof value.personId !== "number" ||
        typeof value.name !== "string"
      ) {
        throw new Error("scorecard person is missing personId or name");
      }
      if (typeof value.from !== "string" || typeof value.to !== "string") {
        throw new Error(`scorecard person ${value.personId} is missing dates`);
      }
      return { personId: value.personId, name: value.name, from: value.from, to: value.to };
    }),
    games: parsed.games.map((value) => {
      if (!isRecord(value) || typeof value.gamePk !== "number" || typeof value.date !== "string") {
        throw new Error("scorecard game is missing gamePk or date");
      }
      return {
        gamePk: value.gamePk,
        date: value.date,
        status: requireText(value.status, "status"),
        doubleheaderFlag: requireText(value.doubleheaderFlag, "doubleheaderFlag"),
        startTimeUtc: requireText(value.startTimeUtc, "start"),
      };
    }),
    appearances: parsed.appearances.map((value) => {
      if (!isRecord(value) || typeof value.id !== "number" || typeof value.personId !== "number") {
        throw new Error("scorecard appearance is missing id or personId");
      }
      return {
        id: value.id,
        personId: value.personId,
        gamePk: requireNumber(value.gamePk, "gamePk"),
        pitches: value.pitches === null ? null : requireNumber(value.pitches, "pitches"),
        battersFaced:
          value.battersFaced === null ? null : requireNumber(value.battersFaced, "battersFaced"),
        isStarter: value.isStarter === true,
      };
    }),
  };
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
