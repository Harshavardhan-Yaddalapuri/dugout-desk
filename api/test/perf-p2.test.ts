import { writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { loadBoard } from "../src/gameday/board.js";
import { repoRoot } from "../src/paths.js";
import { boardRows } from "../src/rules/board.js";
import { defaultRules } from "../src/rules/defaults.js";
import { traceAppearances } from "../src/rules/trace.js";

const RUNS = 50;
const WARMUP = 5;

function percentile95(samples: number[]): number {
  const sorted = [...samples].sort((left, right) => left - right);
  const index = Math.ceil(sorted.length * 0.95) - 1;
  return sorted[Math.max(0, index)] ?? 0;
}

describe("phase 2 budgets", () => {
  it("keeps the board under 150 ms and the trace under 100 ms", () => {
    const board = loadBoard();
    const pitchers = board.pitchers;
    const asOf = { date: board.asOf };
    for (let i = 0; i < WARMUP; i += 1) {
      const rows = boardRows(pitchers, asOf, defaultRules);
      for (const row of rows) {
        const pitcher = pitchers.find((item) => item.personId === row.personId);
        if (pitcher) {
          traceAppearances(pitcher, row.appearanceIds.pitches7d);
        }
      }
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
        traceAppearances(pitcher, row.appearanceIds.daysRest);
        traceAppearances(pitcher, row.appearanceIds.pitches3d);
        traceAppearances(pitcher, row.appearanceIds.pitches7d);
        traceAppearances(pitcher, row.appearanceIds.battersFaced3d);
        traceAppearances(pitcher, row.appearanceIds.battersFaced7d);
      }
      traceSamples.push(performance.now() - traceStart);
    }
    const boardP95Ms = percentile95(boardSamples);
    const traceP95Ms = percentile95(traceSamples);
    const report = {
      runs: RUNS,
      warmup: WARMUP,
      assumptions:
        "single process, fixture board in memory, 5 warmup runs dropped, no network, no database",
      boardP95Ms: Math.round(boardP95Ms * 1000) / 1000,
      traceP95Ms: Math.round(traceP95Ms * 1000) / 1000,
      boardBudgetMs: 150,
      traceBudgetMs: 100,
    };
    writeFileSync(
      path.join(repoRoot(), "results/perf-p2.json"),
      `${JSON.stringify(report, null, 2)}\n`,
    );
    expect(boardP95Ms).toBeLessThan(150);
    expect(traceP95Ms).toBeLessThan(100);
  });
});
