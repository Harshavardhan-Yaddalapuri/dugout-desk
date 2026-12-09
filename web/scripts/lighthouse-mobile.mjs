import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
import lighthouse from "lighthouse";

const web = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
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
    const audits = {
      "tap-targets": { id: tap.id, score: tap.score, title: tap.title },
      "color-contrast": { id: contrast.id, score: contrast.score, title: contrast.title },
    };
    const summary = {
      url,
      formFactor: "mobile",
      scores: { accessibility: lhr.categories.accessibility?.score ?? null },
      audits,
    };
    writeFileSync(path.join(root, "results/lighthouse-p3.json"), `${JSON.stringify(summary, null, 2)}\n`);
    process.stdout.write(`${JSON.stringify(summary)}\n`);
  } finally {
    await browser.close();
  }
} finally {
  server.kill("SIGTERM");
}

async function waitFor(target) {
  for (let attempt = 0; attempt < 40; attempt += 1) {
    try {
      const response = await fetch(target);
      if (response.ok) {
        return;
      }
    } catch {
      // server still booting
    }
    await delay(250);
  }
  throw new Error(`timed out waiting for ${target}`);
}
