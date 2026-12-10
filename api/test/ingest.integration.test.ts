import { readFileSync } from "node:fs";
import path from "node:path";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPool } from "../src/db/client.js";
import { migrate } from "../src/db/migrate.js";
import { ingestDate } from "../src/ingest/date.js";
import { FixtureStore } from "../src/ingest/fixture-store.js";
import type { CachedBody, CacheStore } from "../src/mlb/client.js";
import { MlbClient } from "../src/mlb/client.js";
import { migrationsDir, repoRoot } from "../src/paths.js";
import { PostgresRepository } from "../src/repository/postgres.js";
import { PostgresWriter } from "../src/repository/postgres-writer.js";

const databaseUrl =
  process.env.TEST_DATABASE_URL ??
  process.env.DATABASE_URL ??
  "postgresql://dugout:dugout@127.0.0.1:5432/dugout";

class MapCache implements CacheStore {
  constructor(private readonly bodies: Map<string, Uint8Array>) {}

  async get(url: string): Promise<CachedBody | null> {
    const body = this.bodies.get(url);
    return body ? { status: 200, body } : null;
  }

  async put(): Promise<void> {
    return undefined;
  }
}

async function loadBodies(): Promise<Map<string, Uint8Array>> {
  const dir = path.join(repoRoot(), "fixtures", "ingest");
  const store = new FixtureStore(dir);
  const bodies = new Map<string, Uint8Array>();
  for (const url of store.urls()) {
    const hit = await store.get(url);
    if (!hit) {
      throw new Error(`missing ingest fixture ${url}`);
    }
    bodies.set(url, hit.body);
  }
  return bodies;
}

function clientFor(cache: CacheStore): MlbClient {
  return new MlbClient({
    cache,
    clock: { now: () => 0, sleep: async () => undefined },
    userAgent: "test",
    transport: {
      async request() {
        throw new Error("ingest test went live");
      },
    },
  });
}

async function counts(
  pool: pg.Pool,
): Promise<{ games: number; appearances: number; pitches: number }> {
  const result = await pool.query<{ games: string; appearances: string; pitches: string }>(
    `SELECT
       (SELECT count(*) FROM games) AS games,
       (SELECT count(*) FROM appearances) AS appearances,
       (SELECT count(*) FROM pitches) AS pitches`,
  );
  const row = result.rows[0];
  if (!row) {
    throw new Error("count query returned no row");
  }
  return {
    games: Number(row.games),
    appearances: Number(row.appearances),
    pitches: Number(row.pitches),
  };
}

async function signature(pool: pg.Pool): Promise<string> {
  const result = await pool.query<{ digest: string }>(
    `SELECT md5(string_agg(line, E'\\n' ORDER BY line)) AS digest FROM (
       SELECT concat_ws('|', 'team', id, abbreviation, league, division) AS line FROM teams
       UNION ALL
       SELECT concat_ws('|', 'person', id, full_name, coalesce(bats, ''), coalesce(throws, ''), coalesce(primary_position, '')) FROM people
       UNION ALL
       SELECT concat_ws('|', 'game', game_pk, official_date, status, doubleheader_flag, home_team_id, away_team_id, coalesce(start_time_utc::text, '')) FROM games
       UNION ALL
       SELECT concat_ws('|', 'appearance', game_pk, person_id, sequence, is_starter, coalesce(innings::text, ''), coalesce(pitches::text, ''), coalesce(batters_faced::text, '')) FROM appearances
       UNION ALL
       SELECT concat_ws('|', 'pitch', appearance_id, pitch_number, is_pitch, coalesce(pitch_type, ''), coalesce(velocity::text, '')) FROM pitches
     ) rows`,
  );
  return result.rows[0]?.digest ?? "";
}

describe("ingest postgres", () => {
  let pool: pg.Pool;

  beforeAll(async () => {
    pool = createPool(databaseUrl);
    await migrate(pool, "up", migrationsDir());
    await pool.query(
      "TRUNCATE pitches, roster_stints, appearances, games, people, teams RESTART IDENTITY CASCADE",
    );
  });

  afterAll(async () => {
    await pool.end();
  });

  it("writes the same rows and checksum on a second run, and updates a pitch count in place", async () => {
    const bodies = await loadBodies();
    const writer = new PostgresWriter(pool);
    await ingestDate("2024-06-30", clientFor(new MapCache(bodies)), writer);
    const firstCounts = await counts(pool);
    const firstSignature = await signature(pool);
    expect(firstCounts).toEqual({ games: 2, appearances: 5, pitches: 4 });
    const stored = await pool.query<{
      pitch_number: number;
      pitch_type: string | null;
      velocity: string | null;
      spin_rate: number | null;
      zone: number | null;
    }>(
      `SELECT pitch_number, pitch_type, velocity::text, spin_rate, zone
       FROM pitches
       JOIN appearances ON appearances.id = pitches.appearance_id
       WHERE appearances.game_pk = 1001 AND appearances.person_id = 10
       ORDER BY pitch_number`,
    );
    expect(stored.rows).toEqual([
      { pitch_number: 1, pitch_type: "FF", velocity: "95.4", spin_rate: 2400, zone: 5 },
      { pitch_number: 2, pitch_type: "FF", velocity: "96.2", spin_rate: 2410, zone: 4 },
      { pitch_number: 3, pitch_type: "SL", velocity: null, spin_rate: null, zone: 7 },
    ]);
    const repo = new PostgresRepository(pool);
    const firstSplits = await namedSplits(repo);
    expect(firstSplits).toEqual(expectedIngestSplits);
    const firstPlates = await plateRows(pool);
    expect(firstPlates).toHaveLength(10);
    expect(firstPlates.find((row) => row.at_bat_index === 1)).toMatchObject({
      batter_id: 501,
      bat_side: "L",
      pitch_hand: "R",
    });
    expect(firstPlates.find((row) => row.at_bat_index === 5)).toMatchObject({
      batter_id: 501,
      bat_side: "R",
    });

    await ingestDate("2024-06-30", clientFor(new MapCache(bodies)), writer);
    expect(await counts(pool)).toEqual(firstCounts);
    expect(await signature(pool)).toBe(firstSignature);
    expect(await plateRows(pool)).toEqual(firstPlates);
    expect(await namedSplits(repo)).toEqual(firstSplits);

    const boxUrl = "https://statsapi.mlb.com/api/v1/game/1001/boxscore";
    const box = JSON.parse(new TextDecoder().decode(bodies.get(boxUrl))) as {
      teams: { home: { players: { ID10: { stats: { pitching: { numberOfPitches: number } } } } } };
    };
    box.teams.home.players.ID10.stats.pitching.numberOfPitches = 70;
    bodies.set(boxUrl, new TextEncoder().encode(JSON.stringify(box)));
    await ingestDate("2024-06-30", clientFor(new MapCache(bodies)), writer);
    expect(await counts(pool)).toEqual(firstCounts);
    const updated = await pool.query<{ pitches: number }>(
      "SELECT pitches FROM appearances WHERE game_pk = 1001 AND person_id = 10",
    );
    expect(updated.rows[0]?.pitches).toBe(70);
    expect(await signature(pool)).not.toBe(firstSignature);
    expect(await plateRows(pool)).toEqual(firstPlates);
  });
});

const expectedIngestSplits = [
  { personId: 501, role: "hitter", versus: "L", season: 2024, pa: 1, onBase: 1 },
  { personId: 501, role: "hitter", versus: "L", season: "window", pa: 1, onBase: 1 },
  { personId: 501, role: "hitter", versus: "R", season: 2024, pa: 3, onBase: 2 },
  { personId: 501, role: "hitter", versus: "R", season: "window", pa: 3, onBase: 2 },
  { personId: 502, role: "hitter", versus: "L", season: 2024, pa: 2, onBase: 1 },
  { personId: 502, role: "hitter", versus: "L", season: "window", pa: 2, onBase: 1 },
  { personId: 503, role: "pitcher", versus: "L", season: 2024, pa: 2, onBase: 1 },
  { personId: 503, role: "pitcher", versus: "L", season: "window", pa: 2, onBase: 1 },
  { personId: 503, role: "pitcher", versus: "R", season: 2024, pa: 1, onBase: 0 },
  { personId: 503, role: "pitcher", versus: "R", season: "window", pa: 1, onBase: 0 },
];

async function namedSplits(repo: PostgresRepository) {
  const hitters = await repo.listSplits({ personIds: [501, 502], role: "hitter" });
  const pitchers = await repo.listSplits({ personIds: [503], role: "pitcher" });
  return [...hitters, ...pitchers];
}

async function plateRows(pool: pg.Pool) {
  const result = await pool.query<{
    game_pk: string;
    at_bat_index: number;
    batter_id: number;
    bat_side: string;
    pitch_hand: string;
    event_type: string;
    on_base: boolean;
    counts_in_obp: boolean;
  }>(
    `SELECT game_pk::text, at_bat_index, batter_id, bat_side, pitch_hand, event_type, on_base, counts_in_obp
     FROM plate_appearances ORDER BY at_bat_index`,
  );
  return result.rows;
}

describe("ingest fixture bytes", () => {
  it("keeps each committed ingest fixture under 20 KB", () => {
    const dir = path.join(repoRoot(), "fixtures", "ingest");
    const names = [
      "manifest.json",
      "schedule-2024-06-30.json",
      "boxscore-1001.json",
      "boxscore-1002.json",
      "feed-1001.json",
      "feed-1002.json",
    ];
    for (const name of names) {
      expect(readFileSync(path.join(dir, name)).byteLength).toBeLessThanOrEqual(20 * 1024);
    }
  });
});
