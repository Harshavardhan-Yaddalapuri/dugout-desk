import { execFileSync } from "node:child_process";
import { oversizedFixtures, trackedRawPaths } from "../fixtures/hygiene.js";
import { defaultFixturesDir, repoRoot } from "../paths.js";

const root = repoRoot();
const oversized = oversizedFixtures(defaultFixturesDir());
const tracked = execFileSync("git", ["ls-files"], { cwd: root, encoding: "utf8" })
  .split("\n")
  .filter((line) => line.length > 0);
const raw = trackedRawPaths(tracked);
if (oversized.length > 0 || raw.length > 0) {
  for (const item of oversized) {
    console.error(`fixture over 20KB: ${item}`);
  }
  for (const item of raw) {
    console.error(`raw cache path is tracked: ${item}`);
  }
  process.exit(1);
}
console.log("fixtures within 20KB and raw cache is untracked");
