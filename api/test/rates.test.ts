import { describe, expect, it } from "vitest";
import { WOBA_WEIGHTS } from "../src/config.js";
import { type Counting, rateLine } from "../src/domain/rates.js";

const empty: Counting = {
  pa: 0,
  ab: 0,
  h: 0,
  hr: 0,
  bb: 0,
  ibb: 0,
  hbp: 0,
  sf: 0,
  singles: 0,
  doubles: 0,
  triples: 0,
  so: 0,
  reRuns: 0,
};

describe("rate math", () => {
  it("computes avg obp slg ops and the 2013 wOBA weights", () => {
    const counts: Counting = {
      ...empty,
      pa: 200,
      ab: 150,
      h: 40,
      singles: 25,
      doubles: 10,
      triples: 2,
      hr: 3,
      bb: 20,
      ibb: 2,
      hbp: 4,
      sf: 5,
      so: 30,
      reRuns: 12.5,
    };
    const line = rateLine(counts);
    expect(line.avg).toBeCloseTo(40 / 150);
    expect(line.obp).toBeCloseTo((40 + 20 + 4) / (150 + 20 + 4 + 5));
    expect(line.slg).toBeCloseTo((25 + 20 + 6 + 12) / 150);
    expect(line.ops).toBeCloseTo((line.obp ?? 0) + (line.slg ?? 0));
    const numerator =
      WOBA_WEIGHTS.ubb * 18 +
      WOBA_WEIGHTS.hbp * 4 +
      WOBA_WEIGHTS.single * 25 +
      WOBA_WEIGHTS.double * 10 +
      WOBA_WEIGHTS.triple * 2 +
      WOBA_WEIGHTS.hr * 3;
    expect(line.woba).toBeCloseTo(numerator / (150 + 20 - 2 + 5 + 4));
    expect(line.reRuns).toBe(12.5);
    expect(line.sampleWarning).toBeNull();
  });

  it("returns null rates when the denominator is zero", () => {
    const line = rateLine(empty);
    expect(line.avg).toBeNull();
    expect(line.obp).toBeNull();
    expect(line.slg).toBeNull();
    expect(line.ops).toBeNull();
    expect(line.woba).toBeNull();
  });

  it("flags a low plate-appearance sample", () => {
    expect(rateLine({ ...empty, pa: 99 }).sampleWarning).toBe("LOW_PA");
    expect(rateLine({ ...empty, pa: 100 }).sampleWarning).toBeNull();
  });
});
