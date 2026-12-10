import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { repoRoot } from "../src/paths.js";
import { clientKey } from "../src/reports/report.js";

describe("report client key", () => {
  it("treats spoofed forwarding headers as one bucket off Vercel", () => {
    const env = { NODE_ENV: "test" } as NodeJS.ProcessEnv;
    const left = clientKey(
      new Headers({ "x-real-ip": "1.1.1.1", "x-forwarded-for": "2.2.2.2" }),
      env,
    );
    const right = clientKey(
      new Headers({ "x-real-ip": "9.9.9.9", "x-forwarded-for": "8.8.8.8" }),
      env,
    );
    expect(left).toBe("anon");
    expect(right).toBe(left);
    expect(clientKey(new Headers({ "x-real-ip": "1.1.1.1" }), env, "192.0.2.10")).toBe(
      "192.0.2.10",
    );
    expect(clientKey(new Headers({ "x-real-ip": "9.9.9.9" }), env, "192.0.2.10")).toBe(
      "192.0.2.10",
    );
  });
});

describe("hld pool max", () => {
  it("says the pool max is 3", () => {
    const hld = readFileSync(`${repoRoot()}/docs/hld.md`, "utf8");
    expect(hld).toContain("with `max` 3");
    expect(hld).not.toContain("with `max` 4");
  });
});

describe("load measurement sha", () => {
  it("is an ancestor of HEAD whose later diff is not code", () => {
    const body = JSON.parse(readFileSync(`${repoRoot()}/results/load-board.json`, "utf8")) as {
      sha: string;
    };
    execFileSync("git", ["merge-base", "--is-ancestor", body.sha, "HEAD"], { cwd: repoRoot() });
    const names = execFileSync("git", ["diff", "--name-only", body.sha, "HEAD"], {
      cwd: repoRoot(),
      encoding: "utf8",
    })
      .split("\n")
      .filter((name) => name.length > 0);
    const code = names.filter(
      (name) =>
        !name.startsWith("results/") &&
        !name.startsWith("docs/") &&
        !name.startsWith("tasks/") &&
        name !== "CHANGELOG.md",
    );
    expect(code).toEqual([]);
  });
});

describe("list select limits", () => {
  it("puts LIMIT on every multi-row select in the stores", () => {
    const files = [
      "api/src/reports/postgres.ts",
      "api/src/events/store.ts",
      "api/src/observe/stores.ts",
      "api/src/alerts/sink.ts",
      "api/src/refresh/store.ts",
    ];
    const missing: string[] = [];
    for (const file of files) {
      const text = readFileSync(`${repoRoot()}/${file}`, "utf8");
      const parts = text.split("`");
      for (let index = 1; index < parts.length; index += 2) {
        const part = parts[index] ?? "";
        if (!/\bSELECT\b/i.test(part) || !/\bFROM\b/i.test(part)) {
          continue;
        }
        if (/\bLIMIT\b/i.test(part) || /\bcount\s*\(/i.test(part)) {
          continue;
        }
        if (/pg_advisory|EXISTS \(|information_schema|schema_migrations/i.test(part)) {
          continue;
        }
        missing.push(`${file}: ${part.replace(/\s+/g, " ").slice(0, 80)}`);
      }
    }
    expect(missing).toEqual([]);
  });
});
