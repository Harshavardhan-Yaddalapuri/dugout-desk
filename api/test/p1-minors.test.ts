import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { optionState } from "../src/domain/option.js";
import { repoRoot } from "../src/paths.js";

describe("option state own keys", () => {
  it("returns unknown for object prototype names", () => {
    for (const code of ["toString", "constructor", "valueOf", "__proto__"]) {
      expect(optionState(code)).toBe("unknown");
    }
  });
});

describe("backfill window", () => {
  it("prints one line and exits 1 for a date outside 2023-2025", () => {
    let stderr = "";
    let status = 0;
    try {
      execFileSync("tsx", ["src/cli/backfill.ts", "--from", "2022-04-01", "--to", "2022-04-01"], {
        cwd: path.join(repoRoot(), "api"),
        encoding: "utf8",
        env: {
          ...process.env,
          DATABASE_URL: "postgresql://dugout:dugout@127.0.0.1:5432/dugout",
        },
      });
    } catch (error) {
      const failed = error as { status?: number; stderr?: string };
      status = failed.status ?? 1;
      stderr = failed.stderr ?? "";
    }
    expect(status).toBe(1);
    expect(stderr.trim()).toBe("date 2022-04-01 is outside 2023-2025");
  });
});

describe("docs that describe the code", () => {
  it("does not claim a generator wrote the schema notes", () => {
    const schema = readFileSync(path.join(repoRoot(), "docs/schema.md"), "utf8");
    expect(schema.startsWith("# Schema\n\nGenerated from ")).toBe(false);
    expect(schema).toContain("0001_init.up.sql");
    expect(schema).toContain("0004_integrity.up.sql");
  });

  it("says a missing live feed is not fetched", () => {
    const readme = readFileSync(path.join(repoRoot(), "README.md"), "utf8");
    const line = readme.split("\n").find((row) => row.startsWith("`pnpm backfill` walks"));
    expect(line).toBeDefined();
    expect(line).toMatch(/live feed is never fetched/);
  });
});
