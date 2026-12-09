import { readFileSync } from "node:fs";
import { parseDataset, readDataset } from "../fixtures/dataset.js";
import { checkDataset, renderFailures } from "../integrity/check.js";
import { defaultFixturesDir } from "../paths.js";

const fixtureFlag = process.argv.indexOf("--fixture");
const fixturePath = fixtureFlag >= 0 ? process.argv[fixtureFlag + 1] : undefined;
const data = fixturePath
  ? parseDataset(JSON.parse(readFileSync(fixturePath, "utf8")))
  : readDataset(defaultFixturesDir());
const failures = checkDataset(data);
process.stdout.write(renderFailures(failures));
process.exit(failures.length === 0 ? 0 : 1);
