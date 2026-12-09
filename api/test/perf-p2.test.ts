import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { repoRoot } from "../src/paths.js";
import type { BoardPitcher } from "../src/rules/board.js";
import { boardRows } from "../src/rules/board.js";
import { defaultRules } from "../src/rules/defaults.js";
import { traceAppearances } from "../src/rules/trace.js";

const RUNS = 50;
const WARMUP = 5;

const pitchers: BoardPitcher[] = Array.from({ length: 8 }, (_, index) => ({
  personId: index + 1,
  name: `P${index + 1}`,
  onActiveRoster: true,
  seasonAppearances: index,
  appearances: [
    {
      id: index + 1,
      gamePk: 100 + index,
      date: "2024-06-15",
      pitches: index * 5,
      battersFaced: index,
      isStarter: false,
      startTimeUtc: "2024-06-15T23:00:00.000Z",
    },
  ],
}));

function percentile95(samples: number[]): number {
  const sorted = [...samples].sort((left, right) => left - right);
  const index = Math.ceil(sorted.length * 0.95) - 1;
  return sorted[Math.max(0, index)] ?? 0;
}

describe("phase 2 budgets", () => {
  it("keeps the in-memory board under 150 ms and the trace under 100 ms", () => {
    const asOf = { date: "2024-06-18" };
    for (let i = 0; i < WARMUP; i += 1) {
      boardRows(pitchers, asOf, defaultRules);
    }
    const boardSamples: number[] = [];
    const traceSamples: number[] = [];
    for (let i = 0; i < RUNS; i += 1) {
      const boardStart = performance.now();
      const rows = boardRows(pitchers, asOf, defaultRules);
      boardSamples.push(performance.now() - boardStart);
      const traceStart = performance.now();
      for (const row of rows) {
        const pitcher = pitchers.find((item) => item.personId === row.personId);
        if (!pitcher) {
          continue;
        }
        traceAppearances(pitcher, row.appearanceIds.pitches7d);
      }
      traceSamples.push(performance.now() - traceStart);
    }
    const boardP95Ms = Math.round(percentile95(boardSamples) * 1000) / 1000;
    const traceP95Ms = Math.round(percentile95(traceSamples) * 1000) / 1000;
    expect(boardP95Ms).toBeLessThan(150);
    expect(traceP95Ms).toBeLessThan(100);
    if (process.env.PERF_WRITE === "1") {
      const file = path.join(repoRoot(), "results/perf-p2.json");
      const current = JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>;
      current.inMemory = {
        runs: RUNS,
        warmup: WARMUP,
        boardP95Ms,
        traceP95Ms,
        assumptions:
          "single process, 8 pitchers in memory, 5 warmup runs dropped, no network, no database",
      };
      writeFileSync(file, `${JSON.stringify(current, null, 2)}\n`);
    }
  });
});
