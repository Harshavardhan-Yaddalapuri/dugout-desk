import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync, statSync } from "node:fs";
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
  it("caps every list select under api/src", () => {
    expect(uncappedSelects(repoRoot())).toEqual([]);
  });
});

// Single-row reads carry LIMIT. Aggregates (count, max, min, sum) are not lists.
// A ping, an advisory lock, a catalog read, and an existence check are not lists.
// Integrity reports every defect. Rebuilding stints reads every roster snapshot.
const LIST_ALLOW =
  /\bLIMIT\b|\bcount\s*\(|\bmax\s*\(|\bmin\s*\(|\bsum\s*\(|\bcoalesce\s*\(|pg_advisory|\bEXISTS\s*\(|information_schema|schema_migrations|SELECT\s+1\b|pg_terminate_backend|pg_total_relation_size|pg_database_size|FROM roster_snapshots/i;

function uncappedSelects(root: string): string[] {
  const missing: string[] = [];
  for (const file of sourceFiles(`${root}/api/src`)) {
    if (file.endsWith("api/src/integrity/check.ts")) {
      continue;
    }
    const text = readFileSync(file, "utf8");
    const relative = file.slice(root.length + 1);
    for (const body of quotedStrings(text)) {
      if (!/\bSELECT\b/i.test(body) || !/\bFROM\b/i.test(body) || LIST_ALLOW.test(body)) {
        continue;
      }
      missing.push(`${relative}: ${body.replace(/\s+/g, " ").slice(0, 80)}`);
    }
    const select = /\.select\s*\(/g;
    for (const match of text.matchAll(select)) {
      const chunk = text.slice(match.index ?? 0, (match.index ?? 0) + 1500);
      const semi = chunk.indexOf(";");
      const part = semi === -1 ? chunk : chunk.slice(0, semi);
      if (/\.limit\s*\(/.test(part) || /\b(count|max|min|sum)\s*\(/.test(part)) {
        continue;
      }
      missing.push(`${relative}: ${part.replace(/\s+/g, " ").slice(0, 80)}`);
    }
  }
  return missing;
}

function sourceFiles(dir: string): string[] {
  const found: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = `${dir}/${name}`;
    if (statSync(full).isDirectory()) {
      found.push(...sourceFiles(full));
    } else if (name.endsWith(".ts")) {
      found.push(full);
    }
  }
  return found;
}

function quotedStrings(source: string): string[] {
  const found: string[] = [];
  const pattern = /`(?:\\.|[^`\\])*`|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/gs;
  for (const match of source.matchAll(pattern)) {
    found.push((match[0] ?? "").slice(1, -1));
  }
  return found;
}
