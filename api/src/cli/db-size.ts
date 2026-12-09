import { readFileSync } from "node:fs";
import path from "node:path";
import { createPool } from "../db/client.js";
import { repoRoot } from "../paths.js";
import { requireDatabaseUrl } from "./args.js";

const pool = createPool(requireDatabaseUrl());
try {
  const tables = await pool.query<{ relname: string; bytes: string }>(
    `SELECT c.relname, pg_total_relation_size(c.oid)::bigint AS bytes
     FROM pg_class c
     JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'public' AND c.relkind = 'r'
     ORDER BY c.relname`,
  );
  const games = await pool.query<{ games: string; pitches: string }>(
    `SELECT (SELECT count(*) FROM games) AS games,
            (SELECT count(*) FROM pitches) AS pitches`,
  );
  const sampleGames = Number(games.rows[0]?.games ?? 0);
  const sampleBytes = tables.rows.reduce((sum, row) => sum + Number(row.bytes), 0);
  console.log("table bytes");
  for (const row of tables.rows) {
    console.log(`${row.relname} ${row.bytes}`);
  }
  console.log(`sample_games ${sampleGames}`);
  console.log(`sample_bytes ${sampleBytes}`);
  const recordedPath = path.join(repoRoot(), "results", "db-size.json");
  try {
    const recorded = JSON.parse(readFileSync(recordedPath, "utf8")) as {
      bytesPerGame?: number;
      estimatedBytes?: number;
      percentOf1Gb?: number;
      seasonGames?: number;
      pitchesIncluded?: boolean;
    };
    console.log(`bytes_per_game ${recorded.bytesPerGame ?? "not-recorded"}`);
    console.log(`season_games ${recorded.seasonGames ?? "not-recorded"}`);
    console.log(`estimated_bytes ${recorded.estimatedBytes ?? "not-recorded"}`);
    console.log(`percent_of_1gb ${recorded.percentOf1Gb ?? "not-recorded"}`);
    console.log(`pitches_included ${recorded.pitchesIncluded ?? "not-recorded"}`);
  } catch {
    console.log("results/db-size.json is not recorded");
  }
} finally {
  await pool.end();
}
