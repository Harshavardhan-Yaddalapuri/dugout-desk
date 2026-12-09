import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPool } from "../src/db/client.js";
import { migrate } from "../src/db/migrate.js";
import { openIngestClient } from "../src/ingest/cache.js";
import { backfill, refresh, seasonCounts } from "../src/ingest/jobs.js";
import { estimateSize } from "../src/ingest/size.js";
import { migrationsDir, repoRoot } from "../src/paths.js";
import { PostgresWriter } from "../src/repository/postgres-writer.js";

const databaseUrl =
  process.env.TEST_DATABASE_URL ??
  process.env.DATABASE_URL ??
  "postgresql://dugout:dugout@127.0.0.1:5432/dugout";

describe("backfill and refresh", () => {
  let pool: pg.Pool;

  beforeAll(async () => {
    pool = createPool(databaseUrl);
    await migrate(pool, "up", migrationsDir());
    await pool.query(
      "TRUNCATE pitches, roster_stints, appearances, games, people, teams, ingest_runs RESTART IDENTITY CASCADE",
    );
  });

  afterAll(async () => {
    await pool.end();
  });

  it("matches the committed manifest and advances freshness", async () => {
    const { client, cache } = openIngestClient({ live: false });
    const writer = new PostgresWriter(pool);
    const loaded = await backfill({
      from: "2024-06-30",
      to: "2024-06-30",
      client,
      cache,
      writer,
      live: false,
      finishedAt: "2026-12-09T12:00:00.000Z",
    });
    expect(loaded.ingested).toEqual(["2024-06-30"]);
    const committed = JSON.parse(
      readFileSync(path.join(repoRoot(), "results", "backfill-manifest.json"), "utf8"),
    ) as { source: string; seasons: unknown };
    expect(committed.source).toBe("fixture");
    expect(await seasonCounts(pool)).toEqual(committed.seasons);

    const before = await pool.query<{ at: Date }>("SELECT max(finished_at) AS at FROM ingest_runs");
    await refresh({
      date: "2024-06-30",
      client,
      cache,
      writer,
      live: false,
      finishedAt: "2026-12-09T13:00:00.000Z",
    });
    const after = await pool.query<{ at: Date }>("SELECT max(finished_at) AS at FROM ingest_runs");
    const beforeAt = before.rows[0]?.at;
    const afterAt = after.rows[0]?.at;
    if (!beforeAt || !afterAt) {
      throw new Error("freshness timestamp missing");
    }
    expect(afterAt.getTime()).toBeGreaterThan(beforeAt.getTime());
  });
});

describe("database size", () => {
  it("scales sample bytes by the season game count", () => {
    const estimate = estimateSize({
      bytesAfterEachGame: [1000, 2000],
      seasonGames: 7000,
      pitchesIncluded: true,
    });
    expect(estimate.bytesPerGame).toBe(1000);
    expect(estimate.estimatedBytes).toBe(1000 + 1000 * 6999);
    expect(estimate.percentOf1Gb).toBeCloseTo((7_000_000 / 1024 ** 3) * 100);
    expect(estimate.pitchesIncluded).toBe(true);
  });

  it("prints per-table sizes", () => {
    const stdout = execFileSync("tsx", ["src/cli/db-size.ts"], {
      cwd: path.join(repoRoot(), "api"),
      encoding: "utf8",
      env: { ...process.env, DATABASE_URL: databaseUrl },
    });
    expect(stdout).toContain("teams");
    expect(stdout).toContain("games");
    expect(stdout).toContain("sample_bytes");
  });
});
