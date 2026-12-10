import { randomUUID } from "node:crypto";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PostgresAlertSink } from "../src/alerts/sink.js";
import { readBoardViewStamp, refreshBoardView } from "../src/db/board-view.js";
import { createPool } from "../src/db/client.js";
import { migrate } from "../src/db/migrate.js";
import { boardCacheKey, loadCached, resetBoardCache } from "../src/desk/board-cache.js";
import { PostgresEventStore } from "../src/events/store.js";
import { PostgresErrorStore, PostgresMetricsStore } from "../src/observe/stores.js";
import { migrationsDir } from "../src/paths.js";
import { PostgresIngestRunStore } from "../src/refresh/store.js";
import { PostgresReportStore } from "../src/reports/postgres.js";

const databaseUrl =
  process.env.TEST_DATABASE_URL ??
  process.env.DATABASE_URL ??
  "postgresql://dugout:dugout@127.0.0.1:5432/dugout";

const TEAM = 920001;
const PERSON = 920002;
const GAME = 920003;

describe("empty view cache stamp", () => {
  let pool: pg.Pool;
  const privateUrl = "postgresql://dugout:dugout@127.0.0.1:5432/dugout_p72";

  beforeAll(async () => {
    const admin = new pg.Client({
      connectionString: "postgresql://dugout:dugout@127.0.0.1:5432/postgres",
    });
    await admin.connect();
    await admin.query("DROP DATABASE IF EXISTS dugout_p72");
    await admin.query("CREATE DATABASE dugout_p72");
    await admin.end();
    pool = createPool(privateUrl);
    await migrate(pool, "up", migrationsDir());
    await pool.query(
      `INSERT INTO teams (id, abbreviation, league, division) VALUES ($1, 'ZZ', 'L', 'D')`,
      [TEAM],
    );
    await pool.query(`INSERT INTO people (id, full_name) VALUES ($1, 'Empty View')`, [PERSON]);
    await pool.query(
      `INSERT INTO games (
         game_pk, official_date, season, game_type, home_team_id, away_team_id,
         status, doubleheader_flag
       ) VALUES ($1, '2024-06-18', 2024, 'R', $2, $2, 'Final', 'N')`,
      [GAME, TEAM],
    );
    await refreshBoardView(pool);
  });

  afterAll(async () => {
    await pool.end();
    const admin = new pg.Client({
      connectionString: "postgresql://dugout:dugout@127.0.0.1:5432/postgres",
    });
    await admin.connect();
    await admin.query("DROP DATABASE IF EXISTS dugout_p72");
    await admin.end();
  });

  async function viewPitches(): Promise<{ sum: number; refreshedAt: string | null }> {
    const result = await pool.query<{ pitches: number | null; refreshed_at: Date | null }>(
      `SELECT pitches, refreshed_at FROM board_appearances WHERE person_id = $1`,
      [PERSON],
    );
    const sum = result.rows.reduce((total, row) => total + (row.pitches ?? 0), 0);
    const refreshedAt = result.rows[0]?.refreshed_at
      ? result.rows[0].refreshed_at.toISOString()
      : null;
    return { sum, refreshedAt };
  }

  async function cachedPitches(): Promise<number> {
    const stamp = await readBoardViewStamp(pool);
    const preview = boardCacheKey(stamp);
    if (preview === "") {
      return (await viewPitches()).sum;
    }
    const model = await loadCached(preview, async () => {
      const loaded = await viewPitches();
      return { key: boardCacheKey(loaded.refreshedAt ?? stamp), pitches: loaded.sum };
    });
    return model.pitches;
  }

  it("does not cache an empty view under the stamp the refresh publishes", async () => {
    await pool.query("DELETE FROM appearances WHERE game_pk = $1", [GAME]);
    await refreshBoardView(pool);
    expect(await readBoardViewStamp(pool)).toBeNull();
    await pool.query(
      `INSERT INTO appearances (
         id, game_pk, person_id, team_id, sequence, is_starter, pitches
       ) VALUES (920004, $1, $2, $3, 1, false, 88)`,
      [GAME, PERSON, TEAM],
    );
    resetBoardCache();
    expect(await cachedPitches()).toBe(0);
    await refreshBoardView(pool);
    expect(await cachedPitches()).toBe(88);
  });
});

describe("list caps", () => {
  let pool: pg.Pool;

  beforeAll(async () => {
    pool = createPool(databaseUrl);
    await migrate(pool, "up", migrationsDir());
  });

  afterAll(async () => {
    await pool.end();
  });

  it("returns 1000 reports from 1001 rows", async () => {
    const ids = Array.from({ length: 1001 }, () => randomUUID());
    await pool.query(
      `INSERT INTO reports (id, cell_path, note, value_shown, created_at)
       SELECT id, '2024-06-18/1/pitches3d', NULL, '1', now()
       FROM unnest($1::uuid[]) AS id`,
      [ids],
    );
    try {
      const rows = await new PostgresReportStore(pool).list();
      expect(rows).toHaveLength(1000);
    } finally {
      await pool.query("DELETE FROM reports WHERE id = ANY($1::uuid[])", [ids]);
    }
  });

  it("returns 1000 events from 1001 rows", async () => {
    const ids = Array.from({ length: 1001 }, () => randomUUID());
    await pool.query(
      `INSERT INTO events (id, name, at, props)
       SELECT id, 'board_viewed', now(), '{}'::jsonb
       FROM unnest($1::uuid[]) AS id`,
      [ids],
    );
    try {
      const rows = await new PostgresEventStore(pool).list();
      expect(rows).toHaveLength(1000);
    } finally {
      await pool.query("DELETE FROM events WHERE id = ANY($1::uuid[])", [ids]);
    }
  });

  it("returns 1000 errors from 1001 rows", async () => {
    const ids = Array.from({ length: 1001 }, () => randomUUID());
    await pool.query(
      `INSERT INTO errors (id, at, release, route, error_class, message, request_id, source)
       SELECT id, '2098-01-01T00:00:00Z', 'dev', '/board', 'Error', '', id::text, 'server'
       FROM unnest($1::uuid[]) AS id`,
      [ids],
    );
    try {
      const rows = await new PostgresErrorStore(pool).since("2098-01-01T00:00:00Z");
      expect(rows).toHaveLength(1000);
    } finally {
      await pool.query("DELETE FROM errors WHERE id = ANY($1::uuid[])", [ids]);
    }
  });

  it("returns 1000 metric rows from 1001 rows", async () => {
    const routes = Array.from({ length: 1001 }, (_, index) => `cap-${index}`);
    await pool.query(
      `INSERT INTO request_metrics (bucket, route, count, error_count, p50, p95, p99)
       SELECT '2098-01-01T00:00:00Z', route, 1, 0, 1, 1, 1
       FROM unnest($1::text[]) AS route`,
      [routes],
    );
    try {
      const rows = await new PostgresMetricsStore(pool).since("2098-01-01T00:00:00Z");
      expect(rows).toHaveLength(1000);
    } finally {
      await pool.query(
        "DELETE FROM request_metrics WHERE bucket = '2098-01-01T00:00:00Z' AND route LIKE 'cap-%'",
      );
    }
  });

  it("returns 1000 alerts from 1001 rows", async () => {
    const ids = Array.from({ length: 1001 }, () => randomUUID());
    await pool.query(
      `INSERT INTO alerts (id, rule, state, fired_at, detail)
       SELECT id, 'cap-' || id::text, 'resolved', now(), 'cap'
       FROM unnest($1::uuid[]) AS id`,
      [ids],
    );
    try {
      const rows = await new PostgresAlertSink(pool).list();
      expect(rows.length).toBeLessThanOrEqual(1000);
      expect(rows).toHaveLength(1000);
    } finally {
      await pool.query("DELETE FROM alerts WHERE id = ANY($1::uuid[])", [ids]);
    }
  });

  it("returns 1000 ingest runs from 1001 rows", async () => {
    const store = new PostgresIngestRunStore(pool);
    const ids: number[] = [];
    for (let index = 0; index < 1001; index += 1) {
      const id = await store.start({
        source: "p7fix2-cap",
        startedAt: "2098-02-01T00:00:00.000Z",
        date: "2024-06-18",
      });
      ids.push(id);
    }
    try {
      const rows = await store.since("2098-02-01T00:00:00.000Z");
      expect(rows).toHaveLength(1000);
    } finally {
      await pool.query("DELETE FROM ingest_runs WHERE source = 'p7fix2-cap'");
    }
  });
});
