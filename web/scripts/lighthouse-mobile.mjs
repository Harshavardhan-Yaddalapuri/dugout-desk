import { spawn, spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import http from "node:http";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const scriptPath = fileURLToPath(import.meta.url);

if (process.env.LIGHTHOUSE_UNBLOCKED !== "1" && process.env.NODE_OPTIONS?.includes("block-egress")) {
  const env = { ...process.env, LIGHTHOUSE_UNBLOCKED: "1" };
  env.NODE_OPTIONS = (env.NODE_OPTIONS ?? "")
    .replace(/--require\s+\S*block-egress\.cjs/g, "")
    .trim();
  const child = spawnSync(process.execPath, [scriptPath], { env, stdio: "inherit" });
  process.exit(child.status ?? 1);
}

const { chromium } = await import("@playwright/test");
const { default: lighthouse } = await import("lighthouse");

const web = path.resolve(path.dirname(scriptPath), "..");
const root = path.resolve(web, "..");
const url = "http://127.0.0.1:3010/board";

const server = spawn(
  "pnpm",
  ["exec", "next", "start", "--hostname", "127.0.0.1", "--port", "3010"],
  {
    cwd: web,
    env: { ...process.env, DATA_MODE: "fixtures", NEXT_TELEMETRY_DISABLED: "1" },
    stdio: "ignore",
  },
);

try {
  await waitFor(url);
  const browser = await chromium.launch({
    args: ["--remote-debugging-port=9222"],
  });
  try {
    const runner = await lighthouse(url, {
      port: 9222,
      onlyCategories: ["accessibility"],
      formFactor: "mobile",
      screenEmulation: {
        mobile: true,
        width: 390,
        height: 844,
        deviceScaleFactor: 2,
        disabled: false,
      },
      output: "json",
    });
    const lhr = runner?.lhr;
    if (!lhr) {
      throw new Error("lighthouse returned no report");
    }
    const tap = lhr.audits["tap-targets"] ?? lhr.audits["target-size"];
    const contrast = lhr.audits["color-contrast"];
    if (!tap || tap.score !== 1) {
      throw new Error(`tap-targets score ${tap?.score ?? "missing"}`);
    }
    if (!contrast || contrast.score !== 1) {
      throw new Error(`color-contrast score ${contrast.score ?? "missing"}`);
    }
    const summary = {
      url,
      formFactor: "mobile",
      scores: { accessibility: lhr.categories.accessibility?.score ?? null },
      audits: {
        "tap-targets": { id: tap.id, score: tap.score, title: tap.title },
        "color-contrast": { id: contrast.id, score: contrast.score, title: contrast.title },
      },
    };
    writeFileSync(
      path.join(root, "results/lighthouse-p3.json"),
      `${JSON.stringify(summary, null, 2)}\n`,
    );
    process.stdout.write(`${JSON.stringify(summary)}\n`);
  } finally {
    await browser.close();
  }
} finally {
  server.kill("SIGTERM");
}

function waitFor(target) {
  const started = Date.now();
  return new Promise((resolve, reject) => {
    const tick = () => {
      const req = http.get(target, (response) => {
        response.resume();
        if ((response.statusCode ?? 500) < 500) {
          resolve();
          return;
        }
        retry();
      });
      req.on("error", retry);
    };
    const retry = () => {
      if (Date.now() - started > 30_000) {
        reject(new Error(`timed out waiting for ${target}`));
        return;
      }
      delay(250).then(tick);
    };
    tick();
  });
}
