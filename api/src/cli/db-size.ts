import { readFileSync } from "node:fs";
import path from "node:path";
import { createPool } from "../db/client.js";
import { estimateSize } from "../ingest/size.js";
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
  const games = await pool.query<{ games: string }>("SELECT count(*)::text AS games FROM games");
  console.log("table bytes");
  for (const row of tables.rows) {
    console.log(`${row.relname} ${row.bytes}`);
  }
  console.log(`sample_games ${games.rows[0]?.games ?? 0}`);
  const sampleBytes = tables.rows.reduce((sum, row) => sum + Number(row.bytes), 0);
  console.log(`sample_bytes ${sampleBytes}`);
  const countsPath = path.join(repoRoot(), "results", "season-game-counts.json");
  const counts = JSON.parse(readFileSync(countsPath, "utf8")) as {
    games?: number;
    bytesAfterEachGame?: number[];
  };
  const estimate = estimateSize({
    bytesAfterEachGame: counts.bytesAfterEachGame ?? [],
    seasonGames: typeof counts.games === "number" ? counts.games : null,
    pitchesIncluded: true,
  });
  console.log(`bytes_per_game ${estimate.bytesPerGame}`);
  console.log(`season_games ${estimate.seasonGames ?? "not-cached"}`);
  console.log(`estimated_bytes ${estimate.estimatedBytes ?? "not-cached"}`);
  console.log(`percent_of_1gb ${estimate.percentOf1Gb ?? "not-cached"}`);
  console.log(`pitches_included ${estimate.pitchesIncluded}`);
} finally {
  await pool.end();
}
