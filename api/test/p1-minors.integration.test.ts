import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPool } from "../src/db/client.js";
import { migrate } from "../src/db/migrate.js";
import { migrationsDir } from "../src/paths.js";
import { PostgresWriter } from "../src/repository/postgres-writer.js";

const databaseUrl =
  process.env.TEST_DATABASE_URL ??
  process.env.DATABASE_URL ??
  "postgresql://dugout:dugout@127.0.0.1:5432/dugout";

const teamA = { id: 10, abbreviation: "AAA", league: "AL", division: "ALE" };
const teamB = { id: 20, abbreviation: "BBB", league: "AL", division: "ALE" };
const personIds = Array.from({ length: 12 }, (_, index) => 500 + index);

function people(order: number[], label: string) {
  return order.map((id) => ({
    id,
    fullName: `${label} ${id}`,
    bats: null,
    throws: null,
    primaryPosition: "P" as const,
    debut: null,
  }));
}

function players(order: number[]) {
  return order.map((personId) => ({
    personId,
    position: "P",
    statusCode: "A",
    statusDescription: "Active",
  }));
}

describe("concurrent roster sync", () => {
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

  it("does not deadlock when active and 40Man upsert the same people in opposite order", async () => {
    await reset();
    const writer = new PostgresWriter(pool);
    const reverse = [...personIds].reverse();
    for (let attempt = 0; attempt < 12; attempt += 1) {
      await Promise.all([
        writer.syncRoster({
          team: teamA,
          people: people(personIds, `active-${attempt}`),
          snapshot: {
            teamId: teamA.id,
            rosterType: "active",
            date: "2024-06-01",
            players: players(personIds),
          },
        }),
        writer.syncRoster({
          team: teamB,
          people: people(reverse, `forty-${attempt}`),
          snapshot: {
            teamId: teamB.id,
            rosterType: "40Man",
            date: "2024-06-01",
            players: players(reverse),
          },
        }),
      ]);
    }
    const rows = await pool.query<{ n: number }>(
      "SELECT count(DISTINCT person_id)::int AS n FROM roster_stints",
    );
    expect(rows.rows[0]?.n).toBe(personIds.length);
  }, 30000);
});
