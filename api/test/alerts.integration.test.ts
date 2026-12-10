import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AlertSink } from "../src/alerts/sink.js";
import { MemoryAlertSink, PostgresAlertSink } from "../src/alerts/sink.js";
import { createPool } from "../src/db/client.js";
import { migrate } from "../src/db/migrate.js";
import { migrationsDir } from "../src/paths.js";
import { REFRESH_FAILED, runNightly } from "../src/refresh/nightly.js";
import type { IngestRunStore } from "../src/refresh/store.js";
import { MemoryIngestRunStore, PostgresIngestRunStore } from "../src/refresh/store.js";

const databaseUrl =
  process.env.TEST_DATABASE_URL ??
  process.env.DATABASE_URL ??
  "postgresql://dugout:dugout@127.0.0.1:5432/dugout";

describe("alert and ingest run stores", () => {
  let pool: pg.Pool;

  beforeAll(async () => {
    pool = createPool(databaseUrl);
    await migrate(pool, "up", migrationsDir());
  });

  afterAll(async () => {
    await pool.end();
  });

  it("keeps one firing row on memory and postgres", async () => {
    await assertStores(new MemoryIngestRunStore(), new MemoryAlertSink());
    const runs = new PostgresIngestRunStore(pool);
    const alerts = new PostgresAlertSink(pool);
    try {
      await assertStores(runs, alerts);
    } finally {
      await pool.query("DELETE FROM alerts WHERE rule = $1", [REFRESH_FAILED]);
      await pool.query("DELETE FROM ingest_runs WHERE source = 'schedule' AND status = 'failed'");
      await pool.query("DELETE FROM ingest_runs WHERE source = 'schedule' AND rows = 4");
    }
  });

  it("lists the ingest_runs and alerts columns", async () => {
    const runs = await pool.query<{ column_name: string }>(
      `SELECT column_name FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'ingest_runs'
       ORDER BY ordinal_position`,
    );
    expect(runs.rows.map((row) => row.column_name)).toEqual([
      "id",
      "kind",
      "from_date",
      "to_date",
      "finished_at",
      "ok",
      "source",
      "started_at",
      "status",
      "rows",
      "error_class",
    ]);
    const alerts = await pool.query<{ column_name: string }>(
      `SELECT column_name FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'alerts'
       ORDER BY ordinal_position`,
    );
    expect(alerts.rows.map((row) => row.column_name)).toEqual([
      "id",
      "rule",
      "state",
      "fired_at",
      "resolved_at",
      "detail",
    ]);
  });
});

async function assertStores(runs: IngestRunStore, alerts: AlertSink): Promise<void> {
  const clock = { now: () => new Date("2024-06-18T16:00:00.000Z") };
  const failed = await runNightly({
    clock,
    runs,
    alerts,
    webhookUrl: null,
    source: {
      async run() {
        throw new Error("forced");
      },
    },
  });
  expect(failed.status).toBe("failed");
  expect((await runs.latest())?.status).toBe("failed");
  expect(await alerts.openRules()).toEqual([REFRESH_FAILED]);
  await runNightly({
    clock,
    runs,
    alerts,
    webhookUrl: null,
    source: {
      async run() {
        throw new Error("forced");
      },
    },
  });
  expect(await alerts.openRules()).toEqual([REFRESH_FAILED]);
  await runNightly({
    clock,
    runs,
    alerts,
    webhookUrl: null,
    source: {
      async run() {
        return { rows: 4 };
      },
    },
  });
  expect(await alerts.openRules()).toEqual([]);
  const listed = await alerts.list();
  expect(listed.some((row) => row.state === "resolved" && row.detail === "refresh recovered")).toBe(
    true,
  );
}
