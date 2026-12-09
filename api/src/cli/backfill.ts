import { createPool } from "../db/client.js";
import { openIngestClient } from "../ingest/cache.js";
import { backfill, seasonCounts } from "../ingest/jobs.js";
import { assertCalendarDate, SeasonWindowError } from "../mlb/window.js";
import { PostgresWriter } from "../repository/postgres-writer.js";
import { flag, requireDatabaseUrl } from "./args.js";

const fromArg = flag("--from");
const toArg = flag("--to");
if (!fromArg || !toArg) {
  console.error("usage: pnpm backfill -- --from YYYY-MM-DD --to YYYY-MM-DD [--live]");
  process.exit(1);
}
const from = requireWindowDate(fromArg);
const to = requireWindowDate(toArg);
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
} catch (error) {
  if (!(error instanceof SeasonWindowError)) {
    throw error;
  }
  console.error(error.message);
  process.exitCode = 1;
} finally {
  await pool.end();
}
if (process.exitCode) {
  process.exit(process.exitCode);
}

function requireWindowDate(value: string): string {
  try {
    assertCalendarDate(value);
  } catch (error) {
    console.error(error instanceof Error ? error.message : "date is outside 2023-2025");
    process.exit(1);
  }
  return value;
}
