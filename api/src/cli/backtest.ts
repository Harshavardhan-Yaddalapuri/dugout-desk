import { writeFileSync } from "node:fs";
import path from "node:path";
import { runBacktest } from "../backtest/run.js";
import { repoRoot } from "../paths.js";

const text = runBacktest();
const file = path.join(repoRoot(), "results/backtest.json");
writeFileSync(file, text);
process.stdout.write(text);
