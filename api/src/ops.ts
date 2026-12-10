import { type AbandonedDelivery, type AlertRow, PostgresAlertSink } from "./alerts/sink.js";
import { sharedPool } from "./db/pool.js";
import { REFRESH_FAILED, runNightly } from "./refresh/nightly.js";
import { type IngestRunRow, PostgresIngestRunStore } from "./refresh/store.js";

export { REFRESH_FAILED, runNightly } from "./refresh/nightly.js";

export async function forceFailedNightly(databaseUrl: string): Promise<{
  runId: number;
  openRules: string[];
}> {
  const pool = sharedPool(databaseUrl);
  const alerts = new PostgresAlertSink(pool);
  const result = await runNightly({
    clock: { now: () => new Date("2024-06-18T16:00:00.000Z") },
    runs: new PostgresIngestRunStore(pool),
    alerts,
    source: {
      async run() {
        throw new Error("forced");
      },
    },
  });
  return { runId: result.runId, openRules: await alerts.openRules() };
}

export async function opsRecords(
  databaseUrl: string,
  since: string,
): Promise<{
  ingest: IngestRunRow[];
  alerts: AlertRow[];
  abandoned: AbandonedDelivery[];
  latest: IngestRunRow | null;
  lastOk: IngestRunRow | null;
  oldestRunning: IngestRunRow | null;
}> {
  const pool = sharedPool(databaseUrl);
  const runs = new PostgresIngestRunStore(pool);
  const alerts = new PostgresAlertSink(pool);
  return {
    ingest: await runs.since(since),
    alerts: await alerts.list(),
    abandoned: await alerts.listAbandoned(),
    latest: await runs.latest(),
    lastOk: await runs.lastOk(),
    oldestRunning: await runs.oldestRunning(),
  };
}

export async function clearNightly(databaseUrl: string, runId: number): Promise<void> {
  const pool = sharedPool(databaseUrl);
  await pool.query("DELETE FROM ingest_runs WHERE id = $1", [runId]);
  await pool.query("DELETE FROM alerts WHERE rule = $1", [REFRESH_FAILED]);
}
