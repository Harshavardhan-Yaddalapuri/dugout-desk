import { writeFileSync } from "node:fs";
import path from "node:path";
import { CLUB_TEAM_ID } from "../config.js";
import { createPool } from "../db/client.js";
import { repoRoot } from "../paths.js";
import { PostgresRepository } from "../repository/postgres.js";
import { defaultRules } from "../rules/defaults.js";
import { canonicalScorecard, rollup, rulesHash, scoreRange } from "../scorecard/score.js";
import { upsertScorecard } from "../scorecard/store.js";
import { flag } from "./args.js";

const from = flag("--from");
const to = flag("--to");
if (!from || !to) {
  console.error("usage: pnpm scorecard --from <date> --to <date>");
  process.exit(1);
}

const databaseUrl =
  process.env.DATABASE_URL ??
  process.env.TEST_DATABASE_URL ??
  "postgresql://dugout:dugout@127.0.0.1:5432/dugout";
const pool = createPool(databaseUrl);
try {
  const repo = new PostgresRepository(pool);
  const entries = await scoreRange(repo, {
    clubId: CLUB_TEAM_ID,
    from,
    to,
    rules: defaultRules,
  });
  await upsertScorecard(pool, entries);
  const text = canonicalScorecard(
    rollup(entries, { from, to, rulesHash: rulesHash(defaultRules) }),
  );
  const file = path.join(repoRoot(), "results/scorecard-p3.json");
  writeFileSync(file, text);
  process.stdout.write(text);
} finally {
  await pool.end();
}
