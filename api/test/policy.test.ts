import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { USER_AGENT } from "../src/config.js";
import { oversizedFixtures, trackedRawPaths } from "../src/fixtures/hygiene.js";
import { defaultFixturesDir, repoRoot } from "../src/paths.js";

describe("api manifest", () => {
  it("does not depend on an LLM SDK", () => {
    const manifest = JSON.parse(
      readFileSync(new URL("../package.json", import.meta.url), "utf8"),
    ) as {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };
    const names = [
      ...Object.keys(manifest.dependencies ?? {}),
      ...Object.keys(manifest.devDependencies ?? {}),
    ];
    const banned = ["openai", "@anthropic-ai/sdk", "langchain", "@langchain/core", "ai"];
    for (const name of banned) {
      expect(names).not.toContain(name);
    }
  });
});

describe("fixture hygiene", () => {
  it("keeps committed fixtures at or under 20KB", () => {
    expect(oversizedFixtures(defaultFixturesDir())).toEqual([]);
  });

  it("tracks no private keys or cloud access key ids", () => {
    const root = repoRoot();
    const tracked = execFileSync("git", ["ls-files"], { cwd: root, encoding: "utf8" })
      .split("\n")
      .filter((line) => line.length > 0);
    for (const file of tracked) {
      if (file === "tests/security/fake-key.fixture") {
        continue;
      }
      const text = readFileSync(path.join(root, file), "utf8");
      const privateKeyMarker = `BEGIN ${"PRIVATE"} KEY`;
      const accessKeyPrefix = `AK${"IA"}`;
      expect(text.includes(privateKeyMarker)).toBe(false);
      expect(text.includes(accessKeyPrefix)).toBe(false);
    }
  });

  it("does not track the raw cache", () => {
    const tracked = execFileSync("git", ["ls-files"], {
      cwd: repoRoot(),
      encoding: "utf8",
    })
      .split("\n")
      .filter((line) => line.length > 0);
    expect(trackedRawPaths(tracked)).toEqual([]);
  });
});

describe("network and identity", () => {
  it("fails if fetch is called", () => {
    expect(() => fetch("https://statsapi.mlb.com/api/v1/schedule")).toThrow(/network disabled/);
  });

  it("names the repo in the user agent", () => {
    expect(USER_AGENT).toContain("dugout-desk");
    expect(USER_AGENT).toContain("personal portfolio");
  });
});
