import { execFileSync } from "node:child_process";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { readDataset } from "../src/fixtures/dataset.js";
import { checkDataset, renderFailures } from "../src/integrity/check.js";
import { defaultFixturesDir, repoRoot } from "../src/paths.js";

const MESSAGES = [
  "appearance has no game",
  "game does not have two teams",
  "duplicate gamePk",
  "negative pitch count",
  "doubleheader legs share a gamePk",
  "roster stints overlap",
];

describe("integrity", () => {
  it("prints an empty table for the sample dataset", () => {
    const failures = checkDataset(readDataset(defaultFixturesDir()));
    expect(failures).toEqual([]);
    expect(renderFailures(failures)).toBe("| check | key | detail |\n| --- | --- | --- |\n");
    const stdout = execFileSync("tsx", ["src/cli/integrity.ts"], {
      cwd: path.join(repoRoot(), "api"),
      encoding: "utf8",
    });
    expect(stdout).toBe("| check | key | detail |\n| --- | --- | --- |\n");
  });

  it("reports each planted defect in the corrupt fixture", () => {
    const corrupt = path.join(repoRoot(), "fixtures", "integrity", "corrupt.json");
    let stdout = "";
    let status = 0;
    try {
      execFileSync("tsx", ["src/cli/integrity.ts", "--fixture", corrupt], {
        cwd: path.join(repoRoot(), "api"),
        encoding: "utf8",
      });
    } catch (error) {
      const failed = error as { status?: number; stdout?: string };
      status = failed.status ?? 0;
      stdout = failed.stdout ?? "";
    }
    expect(status).toBe(1);
    for (const message of MESSAGES) {
      expect(stdout).toContain(message);
    }
  });
});
