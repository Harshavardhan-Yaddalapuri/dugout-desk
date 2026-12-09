import { readFileSync } from "node:fs";
import path from "node:path";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPool } from "../src/db/client.js";
import { migrate } from "../src/db/migrate.js";
import { FixtureStore } from "../src/ingest/fixture-store.js";
import { parseRoster } from "../src/ingest/parse.js";
import { syncTeamRoster } from "../src/ingest/roster.js";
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

describe("roster postgres", () => {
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

  it("loads the 2025-04-06 40-man fixture onto stints", async () => {
    const dir = path.join(repoRoot(), "fixtures", "ingest");
    const store = new FixtureStore(dir);
    const bodies = new Map<string, Uint8Array>();
    for (const url of store.urls()) {
      const hit = await store.get(url);
      if (hit) {
        bodies.set(url, hit.body);
      }
    }
    const cache = new MapCache(bodies);
    const client = new MlbClient({
      cache,
      clock: { now: () => 0, sleep: async () => undefined },
      userAgent: "test",
      transport: {
        async request() {
          throw new Error("roster sync went live");
        },
      },
    });
    const writer = new PostgresWriter(pool);
    const input = {
      date: "2025-04-06",
      rosterType: "40Man" as const,
      team: { id: 111, abbreviation: "BOS", league: "AL", division: "ALE" },
      client,
      cache,
      writer,
    };
    await syncTeamRoster(input);
    await syncTeamRoster(input);

    const rosterPath = path.join(dir, "roster-111-2025-04-06-40man.json");
    const expected = parseRoster(new Uint8Array(readFileSync(rosterPath))).map((player) => ({
      personId: player.personId,
      position: player.position,
      statusCode: player.statusCode,
      statusDescription: player.statusDescription,
    }));
    const repo = new PostgresRepository(pool);
    const stints = await repo.listRosterStints(111, "2025-04-06");
    expect(
      stints.map((row) => ({
        personId: row.personId,
        position: row.position,
        statusCode: row.statusCode,
        statusDescription: row.statusDescription,
      })),
    ).toEqual(expected);
    expect(await repo.getPerson(608324)).toMatchObject({
      fullName: "Alex Bregman",
      bats: "R",
      throws: "R",
      debut: "2016-07-25",
    });
    expect(await repo.getPerson(666165)).toMatchObject({
      fullName: "Blake Sabol",
      bats: null,
      throws: null,
    });
  });
});
