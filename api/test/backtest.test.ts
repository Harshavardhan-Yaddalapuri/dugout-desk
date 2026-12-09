import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  BACKTEST_SEED,
  generateSeason,
  runBacktest,
  type SyntheticPa,
  scoreSeason,
} from "../src/backtest/run.js";
import { repoRoot } from "../src/paths.js";

describe("synthetic backtest", () => {
  it("reproduces the committed report byte for byte", () => {
    const committed = readFileSync(path.join(repoRoot(), "results/backtest.json"), "utf8");
    expect(runBacktest()).toBe(committed);
    expect(committed).toContain("synthetic fixture season, not real MLB results");
  });

  it("beats the league-mean baseline, and the calibration bins sum to n", () => {
    const report = scoreSeason(generateSeason(BACKTEST_SEED));
    expect(report.model.logLoss).toBeLessThanOrEqual(report.baseline.logLoss);
    const modelN = report.model.calibration.reduce((sum, bin) => sum + bin.n, 0);
    const baseN = report.baseline.calibration.reduce((sum, bin) => sum + bin.n, 0);
    expect(modelN).toBe(report.predictions.length);
    expect(baseN).toBe(report.predictions.length);
    expect(report.scorecard.seasons).toEqual([2023, 2024, 2025]);
    expect(report.scorecard.n).toBe(report.scorecard.hits + report.scorecard.misses);
  });

  it("does not let a plate appearance change an earlier prediction", () => {
    const season = generateSeason(BACKTEST_SEED);
    const extra: SyntheticPa = {
      date: "2025-06-01",
      batterId: 1,
      pitchHand: "L",
      onBase: true,
    };
    const before = scoreSeason(season).predictions.filter((row) => row.date < extra.date);
    const after = scoreSeason([...season, extra]).predictions.filter(
      (row) => row.date < extra.date,
    );
    expect(after).toEqual(before);
    expect(before.length).toBeGreaterThan(0);
  });
});
