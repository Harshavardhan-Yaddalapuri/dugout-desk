import { readFileSync } from "node:fs";
import { resolveConstraintFile, upsertConstraints } from "../constraints/load.js";
import { createPool } from "../db/client.js";
import { migrate } from "../db/migrate.js";
import { migrationsDir } from "../paths.js";
import { parseConstraints } from "../rules/constraint.js";

const file = process.argv[2];
if (!file) {
  console.error("usage: pnpm constraints:load <file>");
  process.exit(1);
}
const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  console.error("DATABASE_URL is required");
  process.exit(1);
}

const rows = parseConstraints(JSON.parse(readFileSync(resolveConstraintFile(file), "utf8")));
const pool = createPool(databaseUrl);
try {
  await migrate(pool, "up", migrationsDir());
  const count = await upsertConstraints(pool, rows);
  console.log(`upserted ${count}`);
} finally {
  await pool.end();
}
