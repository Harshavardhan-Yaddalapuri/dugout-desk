import { createPool } from "../db/client.js";
import { openIngestClient } from "../ingest/cache.js";
import { backfill, seasonCounts } from "../ingest/jobs.js";
import { PostgresWriter } from "../repository/postgres-writer.js";
import { flag, requireDatabaseUrl } from "./args.js";

const from = flag("--from");
const to = flag("--to");
if (!from || !to) {
  console.error("usage: pnpm backfill -- --from YYYY-MM-DD --to YYYY-MM-DD [--live]");
  process.exit(1);
}
const live = process.argv.includes("--live");
const pool = createPool(requireDatabaseUrl());
const { client, cache } = openIngestClient({
  live,
  onLive(entry) {
    console.log(`${entry.startedAt} ${entry.status} ${entry.bytes} ${entry.url}`);
  },
});
try {
  const result = await backfill({
    from,
    to,
    client,
    cache,
    writer: new PostgresWriter(pool),
    live,
    finishedAt: new Date().toISOString(),
  });
  const counts = await seasonCounts(pool);
  console.log(
    JSON.stringify({ ingested: result.ingested.length, skipped: result.skipped.length, counts }),
  );
} finally {
  await pool.end();
}
