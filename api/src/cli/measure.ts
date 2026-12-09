import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { createPool } from "../db/client.js";
import { openIngestClient } from "../ingest/cache.js";
import { type ParsedGame, parseBoxscore, parseLiveFeed, parseSchedule } from "../ingest/parse.js";
import { estimateSize } from "../ingest/size.js";
import { isRecord } from "../json.js";
import type { LiveLog } from "../mlb/client.js";
import { scheduleSeasonUrl } from "../mlb/endpoints.js";
import { repoRoot } from "../paths.js";
import { PostgresWriter } from "../repository/postgres-writer.js";
import { requireDatabaseUrl } from "./args.js";

const GAME_PKS = [778443, 778563, 778564, 778557];
const requests: LiveLog[] = [];
const { client } = openIngestClient({
  live: true,
  onLive(entry) {
    requests.push(entry);
    console.log(`${entry.startedAt} ${entry.status} ${entry.bytes} ${entry.url}`);
  },
});

const bySeason: Record<string, { games: number; skipped: number }> = {};
const samples = new Map<number, ParsedGame>();
for (const season of [2023, 2024, 2025]) {
  const response = await client.get(scheduleSeasonUrl(season));
  const counted = countSeason(response.body);
  bySeason[String(season)] = { games: counted.games, skipped: counted.skipped };
  for (const game of counted.samples) {
    samples.set(game.gamePk, game);
  }
  console.log(`season ${season} games ${counted.games} skipped ${counted.skipped}`);
}

const pool = createPool(requireDatabaseUrl(), { statementTimeoutMs: 30000 });
const writer = new PostgresWriter(pool);
try {
  await pool.query(
    "TRUNCATE pitches, roster_stints, appearances, games, people, teams RESTART IDENTITY CASCADE",
  );
  const sizes: number[] = [];
  let pitchRows = 0;
  for (const gamePk of GAME_PKS) {
    const sample = samples.get(gamePk);
    if (!sample) {
      throw new Error(`game ${gamePk} was not in the season schedules`);
    }
    const box = await client.get(`https://statsapi.mlb.com/api/v1/game/${gamePk}/boxscore`);
    const feed = await client.get(`https://statsapi.mlb.com/api/v1.1/game/${gamePk}/feed/live`);
    const boxscore = parseBoxscore(box.body);
    const pitches = parseLiveFeed(feed.body);
    pitchRows += pitches.length;
    const teams = new Map<
      number,
      { id: number; abbreviation: string; league: string; division: string }
    >();
    for (const team of [sample.home, sample.away, ...boxscore.teams]) {
      const current = teams.get(team.id);
      const abbreviation = team.abbreviation ?? current?.abbreviation;
      const league = team.league ?? current?.league;
      const division = team.division ?? current?.division;
      if (abbreviation && league && division) {
        teams.set(team.id, { id: team.id, abbreviation, league, division });
      }
    }
    if (!teams.has(sample.home.id) || !teams.has(sample.away.id)) {
      const directory = await client.get(
        "https://statsapi.mlb.com/api/v1/teams?sportId=1&season=2025",
      );
      fillTeams(directory.body, teams, [sample.home.id, sample.away.id]);
    }
    await writer.writeBatch({
      teams: [...teams.values()],
      people: boxscore.appearances.map((row) => ({
        id: row.personId,
        fullName: row.fullName,
        bats: null,
        throws: null,
        primaryPosition: row.primaryPosition,
        debut: null,
      })),
      games: [
        {
          gamePk: sample.gamePk,
          officialDate: sample.officialDate,
          season: sample.season,
          gameType: sample.gameType,
          homeTeamId: sample.home.id,
          awayTeamId: sample.away.id,
          startTimeUtc: sample.startTimeUtc,
          venueId: sample.venueId,
          status: sample.status,
          doubleheaderFlag: sample.doubleheaderFlag,
          resumedFromPk: null,
        },
      ],
      appearances: boxscore.appearances.map((row) => ({
        gamePk: sample.gamePk,
        personId: row.personId,
        teamId: row.teamId,
        sequence: row.sequence,
        isStarter: row.isStarter,
        innings: row.innings,
        battersFaced: row.battersFaced,
        pitches: row.pitches,
        runs: row.runs,
        earnedRuns: row.earnedRuns,
      })),
      pitches: pitches.map((pitch) => ({ gamePk: sample.gamePk, ...pitch })),
    });
    sizes.push(await totalBytes(pool));
    console.log(`after ${sizes.length} game(s): ${sizes[sizes.length - 1]} bytes`);
  }
  const tables = await pool.query<{ relname: string; bytes: string }>(
    `SELECT c.relname, pg_total_relation_size(c.oid)::bigint AS bytes
     FROM pg_class c
     JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'public' AND c.relkind = 'r'
     ORDER BY c.relname`,
  );
  const first = sizes[0] ?? 0;
  const last = sizes[sizes.length - 1] ?? first;
  const marginals: number[] = [];
  for (let index = 1; index < sizes.length; index += 1) {
    marginals.push((sizes[index] ?? 0) - (sizes[index - 1] ?? 0));
  }
  const marginal =
    marginals.length === 0
      ? 0
      : marginals.reduce((sum, value) => sum + value, 0) / marginals.length;
  const seasonGames = Object.values(bySeason).reduce((sum, row) => sum + row.games, 0);
  const estimatedBytes = first + marginal * Math.max(seasonGames - 1, 0);
  const estimate = estimateSize({
    sampleGames: sizes.length,
    sampleBytes: last,
    seasonGames,
    pitchesIncluded: pitchRows > 0,
  });
  estimate.bytesPerGame = marginal;
  estimate.estimatedBytes = estimatedBytes;
  estimate.percentOf1Gb = (estimatedBytes / 1024 ** 3) * 100;
  const results = path.join(repoRoot(), "results");
  mkdirSync(results, { recursive: true });
  writeFileSync(
    path.join(results, "season-game-counts.json"),
    `${JSON.stringify({ source: "cache", seasons: bySeason, games: seasonGames }, null, 2)}\n`,
  );
  writeFileSync(
    path.join(results, "db-size.json"),
    `${JSON.stringify(
      {
        method:
          "Load four regular-season games from boxscores and live feeds. pg_total_relation_size of every public table, indexes included, after each game. Marginal bytes per game is the mean of the three steps. Estimate is the one-game total plus that marginal times the remaining regular-season games counted from the 2023, 2024, and 2025 schedules. Neon free tier is 1 GB. The one-game total includes the first pages of empty tables, so it is not multiplied by itself.",
        tables: Object.fromEntries(tables.rows.map((row) => [row.relname, Number(row.bytes)])),
        pitchesStored: pitchRows,
        bytesAfterEachGame: sizes,
        marginalBytes: marginals,
        ...estimate,
      },
      null,
      2,
    )}\n`,
  );
  const livePath = path.join(results, "live-requests.json");
  let previous: LiveLog[] = [];
  try {
    const parsed: unknown = JSON.parse(readFileSync(livePath, "utf8"));
    if (Array.isArray(parsed)) {
      previous = parsed as LiveLog[];
    }
  } catch {
    previous = [];
  }
  const seen = new Set(previous.map((entry) => `${entry.startedAt} ${entry.url}`));
  const combined = [
    ...previous,
    ...requests.filter((entry) => !seen.has(`${entry.startedAt} ${entry.url}`)),
  ];
  writeFileSync(livePath, `${JSON.stringify(combined, null, 2)}\n`);
  console.log(
    JSON.stringify({ requests: combined.length, seasonGames, pitches: pitchRows, estimate }),
  );
} finally {
  await pool.end();
}

async function totalBytes(pool: ReturnType<typeof createPool>): Promise<number> {
  const result = await pool.query<{ bytes: string }>(
    `SELECT coalesce(sum(pg_total_relation_size(c.oid)), 0)::bigint AS bytes
     FROM pg_class c
     JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'public' AND c.relkind = 'r'`,
  );
  return Number(result.rows[0]?.bytes ?? 0);
}

function countSeason(body: Uint8Array): {
  games: number;
  skipped: number;
  samples: ParsedGame[];
} {
  const parsed: unknown = JSON.parse(new TextDecoder().decode(body));
  if (!isRecord(parsed) || !Array.isArray(parsed.dates)) {
    return { games: 0, skipped: 0, samples: [] };
  }
  let games = 0;
  let skipped = 0;
  const samples: ParsedGame[] = [];
  for (const date of parsed.dates) {
    if (!isRecord(date) || !Array.isArray(date.games)) {
      continue;
    }
    for (const game of date.games) {
      try {
        const rows = parseSchedule(
          new TextEncoder().encode(JSON.stringify({ dates: [{ games: [game] }] })),
        );
        const row = rows[0];
        if (!row) {
          skipped += 1;
          continue;
        }
        games += 1;
        if (GAME_PKS.includes(row.gamePk)) {
          samples.push(row);
        }
      } catch {
        skipped += 1;
      }
    }
  }
  return { games, skipped, samples };
}

function fillTeams(
  body: Uint8Array,
  teams: Map<number, { id: number; abbreviation: string; league: string; division: string }>,
  needed: number[],
): void {
  const parsed: unknown = JSON.parse(new TextDecoder().decode(body));
  if (!isRecord(parsed) || !Array.isArray(parsed.teams)) {
    return;
  }
  for (const row of parsed.teams) {
    if (!isRecord(row) || typeof row.id !== "number" || !needed.includes(row.id)) {
      continue;
    }
    const league =
      isRecord(row.league) && typeof row.league.name === "string" ? row.league.name : null;
    const division =
      isRecord(row.division) && typeof row.division.name === "string" ? row.division.name : null;
    const abbreviation = typeof row.abbreviation === "string" ? row.abbreviation : null;
    if (!abbreviation || !league || !division) {
      continue;
    }
    teams.set(row.id, { id: row.id, abbreviation, league, division });
  }
}
