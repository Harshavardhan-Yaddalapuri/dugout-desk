import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { fitPriorWeight, fractionTowardMean, leagueMean, shrink } from "../src/domain/shrink.js";

const training = [35, 38, 41, 44, 47, 50, 53, 56, 59, 62, 65].map((onBase) => ({
  pa: 100,
  onBase,
}));

describe("shrinkage", () => {
  it("fits the method of moments prior and clamps it", () => {
    expect(leagueMean(training)).toBeCloseTo(0.5, 12);
    expect(fitPriorWeight(training)).toBeCloseTo(32.607225, 5);
    expect(fitPriorWeight([{ pa: 100, onBase: 40 }])).toBe(100);
    expect(
      fitPriorWeight([
        { pa: 20, onBase: 1 },
        { pa: 20, onBase: 19 },
      ]),
    ).toBe(20);
  });

  it("returns the mean when the sample and the prior weight are both zero", () => {
    const result = shrink({ pa: 0, onBase: 0 }, 0.32, 0);
    expect(result.estimate).toBe(0.32);
    expect(result).toMatchObject({ pa: 0, onBase: 0, mean: 0.32, priorWeight: 0 });
  });

  it("moves a 5-PA sample at least 0.8 of the way and a 400-PA sample at most 0.2", () => {
    const mean = leagueMean(training);
    const priorWeight = fitPriorWeight(training);
    const small = shrink({ pa: 5, onBase: 0 }, mean, priorWeight);
    const large = shrink({ pa: 400, onBase: 0 }, mean, priorWeight);
    expect(fractionTowardMean(priorWeight, 5)).toBeGreaterThanOrEqual(0.8);
    expect(fractionTowardMean(priorWeight, 400)).toBeLessThanOrEqual(0.2);
    expect(small.estimate / mean).toBeCloseTo(fractionTowardMean(priorWeight, 5), 12);
    expect(large.estimate / mean).toBeCloseTo(fractionTowardMean(priorWeight, 400), 12);
    expect(small.priorWeight).toBe(priorWeight);
    expect(large).toMatchObject({ pa: 400, onBase: 0, mean, priorWeight });
  });

  it("stays between the raw rate and the mean, and approaches the raw rate as PA grows", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 30 }),
        fc.integer({ min: 1, max: 30 }),
        fc.double({ min: 0, max: 1, noNaN: true }),
        fc.integer({ min: 20, max: 100 }),
        fc.integer({ min: 2, max: 6 }),
        (onBase, pa, mean, priorWeight, steps) => {
          const raw = onBase / pa;
          let previous = Number.POSITIVE_INFINITY;
          for (let step = 1; step <= steps; step += 1) {
            const estimate = shrink(
              { pa: pa * step, onBase: onBase * step },
              mean,
              priorWeight,
            ).estimate;
            const low = Math.min(raw, mean);
            const high = Math.max(raw, mean);
            if (estimate < low - 1e-9 || estimate > high + 1e-9) {
              return false;
            }
            const distance = Math.abs(estimate - raw);
            if (distance > previous + 1e-9) {
              return false;
            }
            previous = distance;
          }
          return true;
        },
      ),
      { numRuns: 100 },
    );
  });
});
