import path from "node:path";
import { createPool } from "../db/client.js";
import { openIngestClient } from "../ingest/cache.js";
import { FixtureStore } from "../ingest/fixture-store.js";
import { refresh } from "../ingest/jobs.js";
import { assertCalendarDate } from "../mlb/window.js";
import { defaultFixturesDir } from "../paths.js";
import { PostgresWriter } from "../repository/postgres-writer.js";
import { flag, requireDatabaseUrl } from "./args.js";

const live = process.argv.includes("--live");
const date = requireRefreshDate(flag("--date") ?? latestScheduleDate());
const pool = createPool(requireDatabaseUrl());
const { client, cache } = openIngestClient({
  live,
  onLive(entry) {
    console.log(`${entry.startedAt} ${entry.status} ${entry.bytes} ${entry.url}`);
  },
});
try {
  const result = await refresh({
    date,
    client,
    cache,
    writer: new PostgresWriter(pool),
    live,
    finishedAt: new Date().toISOString(),
  });
  console.log(
    JSON.stringify({
      date,
      ingested: result.ingested,
      skipped: result.skipped,
      live,
    }),
  );
} finally {
  await pool.end();
}

function requireRefreshDate(value: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    console.error("refresh date must be YYYY-MM-DD");
    process.exit(1);
  }
  try {
    assertCalendarDate(value);
  } catch (error) {
    console.error(error instanceof Error ? error.message : "refresh date must be YYYY-MM-DD");
    process.exit(1);
  }
  return value;
}

function latestScheduleDate(): string {
  const store = new FixtureStore(path.join(defaultFixturesDir(), "ingest"));
  const dates = store
    .urls()
    .filter((url) => url.includes("/schedule?"))
    .map((url) => new URL(url).searchParams.get("date"))
    .filter((value): value is string => value !== null)
    .sort();
  const latest = dates[dates.length - 1];
  if (!latest) {
    console.error("pass --date YYYY-MM-DD");
    process.exit(1);
  }
  return latest;
}
