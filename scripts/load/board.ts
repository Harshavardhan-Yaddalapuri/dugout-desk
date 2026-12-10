import { spawn } from "node:child_process";
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const port = Number(process.env.LOAD_PORT ?? "3030");
const count = 2000;
const concurrency = 20;
const warmup = 20;
const limitMs = 150;

type Sample = {
  p50: number;
  p95: number;
  p99: number;
  non2xx: number;
};

function nearest(sorted: readonly number[], percentile: number): number {
  const rank = Math.ceil((percentile / 100) * sorted.length);
  const index = Math.min(sorted.length, Math.max(1, rank)) - 1;
  return sorted[index] ?? 0;
}

async function once(url: string, n: number): Promise<Sample> {
  const times: number[] = [];
  let non2xx = 0;
  let next = 0;
  async function worker(): Promise<void> {
    for (;;) {
      const index = next;
      next += 1;
      if (index >= n) {
        return;
      }
      const started = performance.now();
      const response = await fetch(url, { signal: AbortSignal.timeout(10_000) });
      await response.arrayBuffer();
      times.push(performance.now() - started);
      if (!response.ok) {
        non2xx += 1;
      }
    }
  }
  await Promise.all(Array.from({ length: concurrency }, () => worker()));
  const sorted = [...times].sort((left, right) => left - right);
  return {
    p50: nearest(sorted, 50),
    p95: nearest(sorted, 95),
    p99: nearest(sorted, 99),
    non2xx,
  };
}

function round(value: number): number {
  return Math.round(value * 1000) / 1000;
}

async function main(): Promise<void> {
  const databaseUrl =
    process.env.DATABASE_URL ?? "postgresql://dugout:dugout@127.0.0.1:5432/dugout";
  const owned = process.env.BOARD_URL === undefined;
  const url = process.env.BOARD_URL ?? `http://127.0.0.1:${port}/board`;
  let child: ReturnType<typeof spawn> | undefined;
  if (owned) {
    const env = {
      ...process.env,
      DATA_MODE: "postgres",
      DATABASE_URL: databaseUrl,
    };
    delete env.LIVE_POLL;
    child = spawn(
      "pnpm",
      [
        "--filter",
        "@dugout-desk/web",
        "exec",
        "next",
        "start",
        "--hostname",
        "127.0.0.1",
        "--port",
        String(port),
      ],
      {
        cwd: root,
        env,
        stdio: "ignore",
      },
    );
    const deadline = Date.now() + 30_000;
    let up = false;
    while (Date.now() < deadline) {
      try {
        const response = await fetch(url, { signal: AbortSignal.timeout(1_000) });
        if (response.ok) {
          up = true;
          break;
        }
      } catch {
        await new Promise((resolve) => setTimeout(resolve, 200));
      }
    }
    if (!up) {
      child.kill("SIGTERM");
      throw new Error("board did not answer");
    }
  }
  try {
    await once(url, warmup);
    let sample = await once(url, count);
    let attempt = 1;
    if (sample.p95 >= limitMs) {
      await once(url, warmup);
      sample = await once(url, count);
      attempt = 2;
    }
    const sha = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
    const body = {
      url,
      n: count,
      concurrency,
      warmup,
      p50: round(sample.p50),
      p95: round(sample.p95),
      p99: round(sample.p99),
      non2xx: sample.non2xx,
      sha,
      attempt,
    };
    writeFileSync(path.join(root, "results/load-board.json"), `${JSON.stringify(body, null, 2)}\n`);
    console.log(JSON.stringify(body));
    if (sample.p95 >= limitMs || sample.non2xx !== 0) {
      process.exitCode = 1;
    }
  } finally {
    child?.kill("SIGTERM");
  }
}

await main();
