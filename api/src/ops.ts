import { PostgresAlertSink } from "./alerts/sink.js";
import { createPool } from "./db/client.js";
import { REFRESH_FAILED, runNightly } from "./refresh/nightly.js";
import { PostgresIngestRunStore } from "./refresh/store.js";

export { REFRESH_FAILED, runNightly } from "./refresh/nightly.js";

export async function forceFailedNightly(databaseUrl: string): Promise<{
  runId: number;
  openRules: string[];
}> {
  const pool = createPool(databaseUrl);
  try {
    const alerts = new PostgresAlertSink(pool);
    const result = await runNightly({
      clock: { now: () => new Date("2024-06-18T16:00:00.000Z") },
      runs: new PostgresIngestRunStore(pool),
      alerts,
      webhookUrl: null,
      source: {
        async run() {
          throw new Error("forced");
        },
      },
    });
    return { runId: result.runId, openRules: await alerts.openRules() };
  } finally {
    await pool.end();
  }
}

export async function clearNightly(databaseUrl: string, runId: number): Promise<void> {
  const pool = createPool(databaseUrl);
  try {
    await pool.query("DELETE FROM ingest_runs WHERE id = $1", [runId]);
    await pool.query("DELETE FROM alerts WHERE rule = $1", [REFRESH_FAILED]);
  } finally {
    await pool.end();
  }
}
