import { readFileSync } from "node:fs";
import path from "node:path";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPool } from "../src/db/client.js";
import { migrate } from "../src/db/migrate.js";
import { ingestDate } from "../src/ingest/date.js";
import type { CacheStore } from "../src/mlb/client.js";
import { MlbClient } from "../src/mlb/client.js";
import { migrationsDir, repoRoot } from "../src/paths.js";
import { PostgresWriter } from "../src/repository/postgres-writer.js";

const databaseUrl =
  process.env.TEST_DATABASE_URL ??
  process.env.DATABASE_URL ??
  "postgresql://dugout:dugout@127.0.0.1:5432/dugout";

const team = { id: 10, abbreviation: "AAA", league: "AL", division: "ALE" };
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

class MapCache implements CacheStore {
  constructor(private readonly bodies: Map<string, Uint8Array>) {}

  async get(url: string) {
    const body = this.bodies.get(url);
    return body ? { status: 200, body } : null;
  }

  async put() {
    return undefined;
  }

  delete(url: string) {
    this.bodies.delete(url);
  }
}

function loadIngest(): MapCache {
  const dir = path.join(repoRoot(), "fixtures", "ingest");
  const files = new Map<string, string>([
    [
      "https://statsapi.mlb.com/api/v1/schedule?sportId=1&date=2024-06-30",
      "schedule-2024-06-30.json",
    ],
    ["https://statsapi.mlb.com/api/v1/game/1001/boxscore", "boxscore-1001.json"],
    ["https://statsapi.mlb.com/api/v1/game/1002/boxscore", "boxscore-1002.json"],
    ["https://statsapi.mlb.com/api/v1.1/game/1001/feed/live", "feed-1001.json"],
    ["https://statsapi.mlb.com/api/v1.1/game/1002/feed/live", "feed-1002.json"],
  ]);
  const bodies = new Map<string, Uint8Array>();
  for (const [url, file] of files) {
    bodies.set(url, new Uint8Array(readFileSync(path.join(dir, file))));
  }
  return new MapCache(bodies);
}

function clientFor(cache: CacheStore): MlbClient {
  return new MlbClient({
    cache,
    clock: { now: () => 0, sleep: async () => undefined },
    userAgent: "test",
    transport: {
      async request(input) {
        throw new Error(`transport called for ${input.url}`);
      },
    },
  });
}

describe("p1.2 postgres", () => {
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
      "TRUNCATE pitches, roster_stints, roster_snapshots, appearances, games, people, teams RESTART IDENTITY CASCADE",
    );
  }

  async function pitchCount(): Promise<number> {
    const result = await pool.query<{ n: number }>("SELECT count(*)::int AS n FROM pitches");
    return result.rows[0]?.n ?? 0;
  }

  it("keeps stored pitches when a later ingest skips the live feed", async () => {
    await reset();
    const cache = loadIngest();
    const writer = new PostgresWriter(pool);
    await ingestDate("2024-06-30", clientFor(cache), writer);
    expect(await pitchCount()).toBe(2);
    cache.delete("https://statsapi.mlb.com/api/v1.1/game/1001/feed/live");
    cache.delete("https://statsapi.mlb.com/api/v1.1/game/1002/feed/live");
    await ingestDate("2024-06-30", clientFor(cache), writer);
    expect(await pitchCount()).toBe(2);
  });

  it("keeps stints when two roster syncs interleave", async () => {
    await reset();
    let release: (() => void) | undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let holding = false;
    const writer = new PostgresWriter(pool, {
      beforeReplaceStints: async () => {
        if (holding) {
          return;
        }
        holding = true;
        await gate;
      },
    });
    const other = { id: 20, abbreviation: "BBB", league: "AL", division: "ALE" };
    const first = writer.syncRoster({
      team,
      people: [],
      snapshot: { teamId: 10, rosterType: "active", date: "2024-06-02", players: [] },
    });
    await waitFor(() => holding);
    const second = writer.syncRoster({
      team: other,
      people: [person],
      snapshot: {
        teamId: 20,
        rosterType: "active",
        date: "2024-06-01",
        players: [player],
      },
    });
    release?.();
    await Promise.all([first, second]);
    const rows = await pool.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM roster_stints WHERE person_id = 1",
    );
    expect(rows.rows[0]?.n).toBeGreaterThan(0);
  });
});

async function waitFor(ready: () => boolean): Promise<void> {
  const started = Date.now();
  while (!ready()) {
    if (Date.now() - started > 2000) {
      throw new Error("interleaving did not start");
    }
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}
