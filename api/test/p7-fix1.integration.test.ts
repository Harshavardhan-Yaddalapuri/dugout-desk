import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import http from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MemoryAlertSink } from "../src/alerts/sink.js";
import { refreshBoardView } from "../src/db/board-view.js";
import { createPool } from "../src/db/client.js";
import { migrate } from "../src/db/migrate.js";
import { migrationsDir, repoRoot } from "../src/paths.js";
import { runNightly } from "../src/refresh/nightly.js";
import { PostgresIngestRunStore } from "../src/refresh/store.js";
import { PostgresRepository } from "../src/repository/postgres.js";

const databaseUrl =
  process.env.TEST_DATABASE_URL ??
  process.env.DATABASE_URL ??
  "postgresql://dugout:dugout@127.0.0.1:5432/dugout";

const TEAM = 910001;
const PERSON = 910002;
const GAME = 910003;

describe("board cache stamp", () => {
  let pool: pg.Pool;

  beforeAll(async () => {
    pool = createPool(databaseUrl);
    await migrate(pool, "up", migrationsDir());
    await pool.query(
      `INSERT INTO teams (id, abbreviation, league, division) VALUES ($1, 'ZZ', 'L', 'D')
       ON CONFLICT (id) DO NOTHING`,
      [TEAM],
    );
    await pool.query(
      `INSERT INTO people (id, full_name) VALUES ($1, 'Cap Pitcher') ON CONFLICT (id) DO NOTHING`,
      [PERSON],
    );
    await pool.query(
      `INSERT INTO games (
         game_pk, official_date, season, game_type, home_team_id, away_team_id,
         status, doubleheader_flag, start_time_utc
       ) VALUES ($1, '2024-06-18', 2024, 'R', $2, $2, 'Final', 'N', '2024-06-18 23:00:00+00')
       ON CONFLICT (game_pk) DO NOTHING`,
      [GAME, TEAM],
    );
    await pool.query("DELETE FROM appearances WHERE game_pk = $1 OR id = 910004", [GAME]);
    await pool.query(
      `INSERT INTO appearances (
         id, game_pk, person_id, team_id, sequence, is_starter, pitches
       ) VALUES (910004, $1, $2, $3, 1, false, 10)`,
      [GAME, PERSON, TEAM],
    );
    await refreshBoardView(pool);
  });

  afterAll(async () => {
    await pool.query("DELETE FROM appearances WHERE game_pk = $1", [GAME]);
    await pool.query("DELETE FROM games WHERE game_pk = $1", [GAME]);
    await pool.query("DELETE FROM people WHERE id = $1", [PERSON]);
    await pool.query("DELETE FROM teams WHERE id = $1 OR id >= 910000", [TEAM]);
    await pool.query("DELETE FROM ingest_runs WHERE source = 'p7fix'");
    await refreshBoardView(pool).catch(() => undefined);
    await pool.end();
  });

  it("does not cache stale pitches under a newer ingest stamp", async () => {
    await pool.query("UPDATE appearances SET pitches = 10 WHERE id = 910004");
    await refreshBoardView(pool);
    const repo = new PostgresRepository(pool);
    const before = await pool.query<{ pitches: number; refreshed_at: Date }>(
      `SELECT pitches, refreshed_at FROM board_appearances WHERE person_id = $1`,
      [PERSON],
    );
    const stamp = before.rows[0]?.refreshed_at.toISOString();
    expect(before.rows[0]?.pitches).toBe(10);
    await pool.query("UPDATE appearances SET pitches = 77 WHERE game_pk = $1", [GAME]);
    await pool.query(
      `INSERT INTO ingest_runs (
         kind, source, from_date, to_date, started_at, finished_at, ok, status, rows
       ) VALUES (
         'refresh', 'p7fix', '2024-06-18', '2024-06-18',
         '2026-12-10T00:00:00Z', '2026-12-10T00:00:01Z', true, 'ok', 1
       )`,
    );
    const during = await pool.query<{ pitches: number; refreshed_at: Date }>(
      `SELECT pitches, refreshed_at FROM board_appearances WHERE person_id = $1`,
      [PERSON],
    );
    expect(during.rows[0]?.pitches).toBe(10);
    expect(during.rows[0]?.refreshed_at.toISOString()).toBe(stamp);

    const keys: string[] = [];
    const { boardCacheKey, loadCached, resetBoardCache } = await import(
      "../src/desk/board-cache.js"
    );
    resetBoardCache();
    const server = http.createServer(async (_req, res) => {
      const snap = await pool.query<{ pitches: number; refreshed_at: Date }>(
        `SELECT pitches, refreshed_at FROM board_appearances WHERE person_id = $1`,
        [PERSON],
      );
      const refreshedAt = snap.rows[0]?.refreshed_at.toISOString() ?? "";
      const key = boardCacheKey(refreshedAt);
      keys.push(key);
      const model = await loadCached(key, async () => ({
        key,
        pitches: snap.rows[0]?.pitches ?? 0,
      }));
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end(`<button data-metric="pitches3d">${model.pitches}</button>`);
    });
    const port = await new Promise<number>((resolve) => {
      server.listen(0, "127.0.0.1", () => {
        const address = server.address();
        resolve(typeof address === "object" && address ? address.port : 0);
      });
    });
    const get = (urlPath: string) =>
      new Promise<string>((resolve, reject) => {
        http
          .get(`http://127.0.0.1:${port}${urlPath}`, (response) => {
            const chunks: Buffer[] = [];
            response.on("data", (chunk: Buffer) => chunks.push(chunk));
            response.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
          })
          .on("error", reject);
      });
    try {
      const first = await get("/board");
      expect(first).toContain(">10<");
      expect(keys[0]).toBe(stamp);
      expect(keys[0]).not.toBe("2026-12-10T00:00:01.000Z");
      await refreshBoardView(pool);
      const second = await get("/board");
      expect(second).toContain(">77<");
      const rows = await repo.listBoardAppearances([PERSON], "2024-06-18");
      expect(rows[0]?.pitches).toBe(77);
      expect(rows[0]?.boardRefreshedAt).not.toBe(stamp);
      expect(keys[1]).toBe(rows[0]?.boardRefreshedAt);
    } finally {
      server.close();
    }
  });

  it("refreshes the view while the nightly run is still running", async () => {
    const runs = new PostgresIngestRunStore(pool);
    let seen = "";
    const result = await runNightly({
      clock: { now: () => new Date("2024-06-19T16:00:00.000Z") },
      runs,
      alerts: new MemoryAlertSink(),
      source: {
        async run() {
          return { rows: 1 };
        },
      },
      beforeOk: async () => {
        const running = await pool.query<{ status: string }>(
          "SELECT status FROM ingest_runs WHERE status = 'running' ORDER BY started_at DESC LIMIT 1",
        );
        seen = running.rows[0]?.status ?? "";
        await pool.query("UPDATE appearances SET pitches = 77 WHERE game_pk = $1", [GAME]);
        await refreshBoardView(pool);
      },
    });
    expect(seen).toBe("running");
    expect(result.status).toBe("ok");
    const view = await pool.query<{ pitches: number }>(
      "SELECT pitches FROM board_appearances WHERE person_id = $1",
      [PERSON],
    );
    expect(view.rows[0]?.pitches).toBe(77);
    await pool.query("DELETE FROM ingest_runs WHERE id = $1", [result.runId]);
  });

  it("returns 1000 rows from a 1001-row table", async () => {
    await pool.query(
      `INSERT INTO teams (id, abbreviation, league, division)
       SELECT g, 'ZZ', 'L', 'D' FROM generate_series(910000, 911000) AS g
       ON CONFLICT (id) DO NOTHING`,
    );
    try {
      const total = await pool.query<{ n: number }>("SELECT count(*)::int AS n FROM teams");
      expect(total.rows[0]?.n).toBeGreaterThan(1000);
      const repo = new PostgresRepository(pool);
      const rows = await repo.listTeams();
      expect(rows).toHaveLength(1000);
    } finally {
      await pool.query("DELETE FROM teams WHERE id >= 910000 AND id <> $1", [TEAM]);
    }
  });
});

describe("board page cache key", () => {
  it("reads the view stamp instead of the ingest stamp", () => {
    const page = readFileSync(path.join(repoRoot(), "web/app/board/page.tsx"), "utf8");
    expect(page).toContain("boardCacheKey");
    expect(page).toContain("loadBoardViewStamp");
    const model = page.slice(
      page.indexOf("async function boardModel"),
      page.indexOf("async function buildBoardModel"),
    );
    expect(model).not.toContain("loadIngestStamp");
  });
});

describe("board smoke", () => {
  it("fails when the board html has no data-metric value", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "board-smoke-"));
    const empty = path.join(dir, "empty.html");
    const filled = path.join(dir, "filled.html");
    writeFileSync(empty, "<h1>Bullpen 2024-06-18</h1><p>How this is computed</p>");
    writeFileSync(filled, '<button data-metric="pitches3d">12</button>');
    const script = path.join(repoRoot(), "scripts/deploy/board-smoke.mjs");
    const blank = spawnSync("node", [script, empty], { encoding: "utf8" });
    const present = spawnSync("node", [script, filled], { encoding: "utf8" });
    expect(blank.status).not.toBe(0);
    expect(present.status).toBe(0);
    const rehearse = readFileSync(path.join(repoRoot(), "scripts/deploy/rehearse.sh"), "utf8");
    expect(rehearse).toContain("board-smoke.mjs");
    expect(rehearse).not.toContain('grep -q "2024-06-18"');
  });
});
