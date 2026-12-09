import { execFileSync } from "node:child_process";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { repoRoot } from "../src/paths.js";

const TSC_ANNOTATION = /^\S.*\(\d+,\d+\): error TS\d+/m;

describe("prove broken type", () => {
  it("shows the deliberate type error without a CI error annotation", () => {
    const stdout = execFileSync("tsx", ["src/cli/prove-broken-type.ts"], {
      cwd: path.join(repoRoot(), "api"),
      encoding: "utf8",
    });
    expect(stdout).toMatch(/not assignable/);
    expect(stdout).not.toMatch(TSC_ANNOTATION);
  });
});
