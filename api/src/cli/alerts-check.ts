import { PostgresAlertSink } from "../alerts/sink.js";
import { systemClock } from "../clock.js";
import { createPool } from "../db/client.js";
import { PostgresErrorStore, PostgresMetricsStore } from "../observe/stores.js";
import { evaluateOps } from "../observe/tick.js";
import { PostgresIngestRunStore } from "../refresh/store.js";
import { requireDatabaseUrl } from "./args.js";

const pool = createPool(requireDatabaseUrl());
try {
  const signals = await evaluateOps({
    clock: systemClock,
    errors: new PostgresErrorStore(pool),
    metrics: new PostgresMetricsStore(pool),
    runs: new PostgresIngestRunStore(pool),
    alerts: new PostgresAlertSink(pool),
  });
  console.log(JSON.stringify(signals));
} finally {
  await pool.end();
}
