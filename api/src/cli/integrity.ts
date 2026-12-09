import { readFileSync } from "node:fs";
import { createPool } from "../db/client.js";
import { parseDataset, readDataset } from "../fixtures/dataset.js";
import { checkDatabase, checkDataset, renderFailures } from "../integrity/check.js";
import { defaultFixturesDir } from "../paths.js";

const fixtureFlag = process.argv.indexOf("--fixture");
const fixturePath = fixtureFlag >= 0 ? process.argv[fixtureFlag + 1] : undefined;
const data = fixturePath
  ? parseDataset(JSON.parse(readFileSync(fixturePath, "utf8")))
  : readDataset(defaultFixturesDir());
const failures = checkDataset(data);
const databaseUrl = process.env.DATABASE_URL;
if (databaseUrl) {
  const pool = createPool(databaseUrl);
  try {
    failures.push(...(await checkDatabase(pool)));
  } finally {
    await pool.end();
  }
}
process.stdout.write(renderFailures(failures));
process.exit(failures.length === 0 ? 0 : 1);
