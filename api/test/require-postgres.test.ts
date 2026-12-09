import { spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import { repoRoot } from "../src/paths.js";

describe("require postgres", () => {
  it("fails once and names the url and the start command", () => {
    const result = spawnSync(process.execPath, ["scripts/require-postgres.mjs"], {
      cwd: repoRoot(),
      env: {
        ...process.env,
        DATABASE_URL: "postgresql://dugout:dugout@127.0.0.1:1/dugout",
      },
      encoding: "utf8",
    });
    expect(result.status).toBe(1);
    expect(result.stderr.match(/ECONNREFUSED/g) ?? []).toHaveLength(0);
    expect(result.stderr).toContain("postgresql://dugout:dugout@127.0.0.1:1/dugout");
    expect(result.stderr).toContain("docker compose up -d postgres");
    expect(result.stderr.split("Postgres is not accepting").length - 1).toBe(1);
  });
});
