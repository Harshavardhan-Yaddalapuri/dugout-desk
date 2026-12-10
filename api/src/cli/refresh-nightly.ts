import { PostgresAlertSink } from "../alerts/sink.js";
import { systemClock } from "../clock.js";
import { refreshBoardView } from "../db/board-view.js";
import { createPool } from "../db/client.js";
import { openIngestClient } from "../ingest/cache.js";
import { refresh } from "../ingest/jobs.js";
import { runNightly } from "../refresh/nightly.js";
import { PostgresIngestRunStore } from "../refresh/store.js";
import { PostgresWriter } from "../repository/postgres-writer.js";
import type { StatsWriter } from "../repository/writer.js";
import { requireDatabaseUrl } from "./args.js";

const pool = createPool(requireDatabaseUrl());
const { client, cache } = openIngestClient({ live: false });
const inner = new PostgresWriter(pool);
const writer: StatsWriter = {
  writeBatch: (batch) => inner.writeBatch(batch),
  syncRoster: (input) => inner.syncRoster(input),
  async recordRun() {},
};

try {
  const result = await runNightly({
    clock: systemClock,
    runs: new PostgresIngestRunStore(pool),
    alerts: new PostgresAlertSink(pool),
    source: {
      async run(date) {
        const loaded = await refresh({
          date,
          client,
          cache,
          writer,
          live: false,
          finishedAt: new Date().toISOString(),
        });
        return { rows: loaded.ingested.length };
      },
    },
    beforeOk: () => refreshBoardView(pool),
  });
  console.log(JSON.stringify(result));
} finally {
  await pool.end();
}
