import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { repoRoot } from "../src/paths.js";

function run(script: string, env: NodeJS.ProcessEnv) {
  try {
    const stdout = execFileSync("bash", [path.join(repoRoot(), "scripts/deploy", script)], {
      encoding: "utf8",
      env,
    });
    return { status: 0, output: stdout };
  } catch (error) {
    const failed = error as { status?: number; stdout?: string; stderr?: string };
    return {
      status: failed.status ?? 1,
      output: `${failed.stdout ?? ""}${failed.stderr ?? ""}`,
    };
  }
}

describe("deploy scripts", () => {
  it("refuses up and down without tokens and does not print a provided token", () => {
    const env = { ...process.env };
    delete env.VERCEL_TOKEN;
    delete env.NEON_API_KEY;
    const up = run("up.sh", env);
    const down = run("down.sh", env);
    expect(up.status).not.toBe(0);
    expect(down.status).not.toBe(0);
    expect(up.output).toContain("VERCEL_TOKEN");
    expect(up.output).toContain("NEON_API_KEY");
    expect(down.output).toContain("VERCEL_TOKEN");
    const leaked: NodeJS.ProcessEnv = {
      ...process.env,
      VERCEL_TOKEN: "vercel-token-should-not-leak",
    };
    delete leaked.NEON_API_KEY;
    const partial = run("up.sh", leaked);
    expect(partial.status).not.toBe(0);
    expect(partial.output).not.toContain("vercel-token-should-not-leak");
  });

  it("keeps the nightly refresh and the alert cron off until the deploy var is set", () => {
    const refresh = readFileSync(path.join(repoRoot(), ".github/workflows/refresh.yml"), "utf8");
    const alerts = readFileSync(path.join(repoRoot(), ".github/workflows/alerts.yml"), "utf8");
    expect(refresh).toContain("pnpm refresh:nightly");
    expect(refresh).not.toContain("--live");
    expect(refresh).toContain("vars.DUGOUT_DEPLOYED == 'true'");
    expect(refresh).toContain("secrets.DATABASE_URL");
    expect(alerts).toContain("*/5 * * * *");
    expect(alerts).toContain("pnpm alerts:check");
    expect(alerts).toContain("vars.DUGOUT_DEPLOYED == 'true'");
    expect(alerts).not.toContain("LIVE_POLL");
  });
});
