import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { repoRoot } from "../src/paths.js";
import {
  type AsOf,
  type AvailabilityState,
  type EngineAppearance,
  evaluateAvailability,
  isShortRestStart,
  restDate,
  sampleConfidence,
  venueLocalDate,
} from "../src/rules/availability.js";
import { defaultRules } from "../src/rules/defaults.js";

const AS_OF = "2024-06-18";

function day(iso: string, delta: number): string {
  const utc = new Date(`${iso}T00:00:00Z`);
  utc.setUTCDate(utc.getUTCDate() + delta);
  return utc.toISOString().slice(0, 10);
}

function pitched(input: {
  id: number;
  gamePk: number;
  date: string;
  pitches: number | null;
  battersFaced?: number | null;
  isStarter?: boolean;
  startTimeUtc?: string | null;
}): EngineAppearance {
  return {
    id: input.id,
    gamePk: input.gamePk,
    date: input.date,
    pitches: input.pitches,
    battersFaced: input.battersFaced ?? 1,
    isStarter: input.isStarter ?? false,
    startTimeUtc: input.startTimeUtc ?? null,
  };
}

type Expected = {
  state: AvailabilityState;
  daysRest: number | null;
  lastAppearance: string | null;
  pitches3d: number | null;
  pitches7d: number | null;
  battersFaced3d: number | null;
  battersFaced7d: number | null;
  backToBack: boolean;
  reasons: string[];
  completeness: "complete" | "partial";
  daysRestIds?: number[];
  pitches3dIds?: number[];
};

function expectCase(appearances: EngineAppearance[], asOf: AsOf, expected: Expected): void {
  const result = evaluateAvailability(appearances, asOf, defaultRules);
  expect(result.state).toBe(expected.state);
  expect(result.daysRest).toBe(expected.daysRest);
  expect(result.lastAppearance).toBe(expected.lastAppearance);
  expect(result.pitches3d).toBe(expected.pitches3d);
  expect(result.pitches7d).toBe(expected.pitches7d);
  expect(result.battersFaced3d).toBe(expected.battersFaced3d);
  expect(result.battersFaced7d).toBe(expected.battersFaced7d);
  expect(result.backToBack).toBe(expected.backToBack);
  expect(result.reasons).toEqual(expected.reasons);
  expect(result.completeness).toBe(expected.completeness);
  if (expected.daysRestIds) {
    expect(result.appearanceIds.daysRest).toEqual(expected.daysRestIds);
  }
  if (expected.pitches3dIds) {
    expect(result.appearanceIds.pitches3d).toEqual(expected.pitches3dIds);
  }
}

describe("availability", () => {
  const yesterday = day(AS_OF, -1);
  const twoAgo = day(AS_OF, -2);
  const threeAgo = day(AS_OF, -3);
  const sevenAgo = day(AS_OF, -7);

  it("has no workload and no rest when the pitcher has not appeared", () => {
    expectCase(
      [],
      { date: AS_OF },
      {
        state: "Available",
        daysRest: null,
        lastAppearance: null,
        pitches3d: 0,
        pitches7d: 0,
        battersFaced3d: 0,
        battersFaced7d: 0,
        backToBack: false,
        reasons: [],
        completeness: "complete",
        daysRestIds: [],
        pitches3dIds: [],
      },
    );
  });

  it("is limited after 10 pitches yesterday", () => {
    expectCase(
      [pitched({ id: 11, gamePk: 100, date: yesterday, pitches: 10, battersFaced: 3 })],
      { date: AS_OF },
      {
        state: "Limited",
        daysRest: 0,
        lastAppearance: yesterday,
        pitches3d: 10,
        pitches7d: 10,
        battersFaced3d: 3,
        battersFaced7d: 3,
        backToBack: false,
        reasons: ["pitched yesterday"],
        completeness: "complete",
        daysRestIds: [11],
        pitches3dIds: [11],
      },
    );
  });

  it("is down at 30 pitches yesterday", () => {
    expectCase(
      [pitched({ id: 12, gamePk: 101, date: yesterday, pitches: 30, battersFaced: 8 })],
      { date: AS_OF },
      {
        state: "Down",
        daysRest: 0,
        lastAppearance: yesterday,
        pitches3d: 30,
        pitches7d: 30,
        battersFaced3d: 8,
        battersFaced7d: 8,
        backToBack: false,
        reasons: ["30 or more pitches yesterday"],
        completeness: "complete",
        daysRestIds: [12],
      },
    );
  });

  it("is down at 50 pitches inside the 3-day window and not yesterday", () => {
    expectCase(
      [pitched({ id: 31, gamePk: 301, date: threeAgo, pitches: 50, battersFaced: 4 })],
      { date: AS_OF },
      {
        state: "Down",
        daysRest: 2,
        lastAppearance: threeAgo,
        pitches3d: 50,
        pitches7d: 50,
        battersFaced3d: 4,
        battersFaced7d: 4,
        backToBack: false,
        reasons: ["50 or more pitches in the last 3 days"],
        completeness: "complete",
      },
    );
  });

  it("stays available at 49 pitches in the 3-day window", () => {
    expectCase(
      [pitched({ id: 32, gamePk: 302, date: threeAgo, pitches: 49, battersFaced: 4 })],
      { date: AS_OF },
      {
        state: "Available",
        daysRest: 2,
        lastAppearance: threeAgo,
        pitches3d: 49,
        pitches7d: 49,
        battersFaced3d: 4,
        battersFaced7d: 4,
        backToBack: false,
        reasons: [],
        completeness: "complete",
      },
    );
  });

  it("is limited at 75 pitches on the 7th day back", () => {
    expectCase(
      [pitched({ id: 71, gamePk: 701, date: sevenAgo, pitches: 75, battersFaced: 6 })],
      { date: AS_OF },
      {
        state: "Limited",
        daysRest: 6,
        lastAppearance: sevenAgo,
        pitches3d: 0,
        pitches7d: 75,
        battersFaced3d: 0,
        battersFaced7d: 6,
        backToBack: false,
        reasons: ["75 or more pitches in the last 7 days"],
        completeness: "complete",
        pitches3dIds: [],
      },
    );
  });

  it("is limited at 12 batters faced in 3 days", () => {
    expectCase(
      [pitched({ id: 41, gamePk: 401, date: threeAgo, pitches: 10, battersFaced: 12 })],
      { date: AS_OF },
      {
        state: "Limited",
        daysRest: 2,
        lastAppearance: threeAgo,
        pitches3d: 10,
        pitches7d: 10,
        battersFaced3d: 12,
        battersFaced7d: 12,
        backToBack: false,
        reasons: ["12 or more batters faced in the last 3 days"],
        completeness: "complete",
      },
    );
  });

  it("is down after pitching on each of the previous 2 days", () => {
    expectCase(
      [
        pitched({ id: 21, gamePk: 201, date: twoAgo, pitches: 5, battersFaced: 2 }),
        pitched({ id: 22, gamePk: 202, date: yesterday, pitches: 5, battersFaced: 2 }),
      ],
      { date: AS_OF },
      {
        state: "Down",
        daysRest: 0,
        lastAppearance: yesterday,
        pitches3d: 10,
        pitches7d: 10,
        battersFaced3d: 4,
        battersFaced7d: 4,
        backToBack: true,
        reasons: ["pitched in each of the previous 2 calendar days"],
        completeness: "complete",
        daysRestIds: [22],
        pitches3dIds: [21, 22],
      },
    );
  });

  it("uses the venue-local date, which can differ by time zone", () => {
    const instant = "2024-06-16T04:30:00.000Z";
    expect(venueLocalDate(instant, "America/New_York")).toBe("2024-06-16");
    expect(venueLocalDate(instant, "America/Los_Angeles")).toBe("2024-06-15");
    const shared = {
      id: 51,
      gamePk: 501,
      pitches: 10,
      battersFaced: 3,
      isStarter: false,
    };
    expectCase(
      [
        {
          ...shared,
          date: restDate({ startUtc: instant, endUtc: instant, timeZone: "America/New_York" }),
        },
      ],
      { date: "2024-06-17" },
      {
        state: "Limited",
        daysRest: 0,
        lastAppearance: "2024-06-16",
        pitches3d: 10,
        pitches7d: 10,
        battersFaced3d: 3,
        battersFaced7d: 3,
        backToBack: false,
        reasons: ["pitched yesterday"],
        completeness: "complete",
      },
    );
    expectCase(
      [
        {
          ...shared,
          date: restDate({ startUtc: instant, endUtc: instant, timeZone: "America/Los_Angeles" }),
        },
      ],
      { date: "2024-06-17" },
      {
        state: "Available",
        daysRest: 1,
        lastAppearance: "2024-06-15",
        pitches3d: 10,
        pitches7d: 10,
        battersFaced3d: 3,
        battersFaced7d: 3,
        backToBack: false,
        reasons: [],
        completeness: "complete",
      },
    );
  });

  it("counts a 22:10 ET start that ends at 01:05 on the start date", () => {
    const startUtc = "2024-06-16T02:10:00.000Z";
    const endUtc = "2024-06-16T05:05:00.000Z";
    const date = restDate({ startUtc, endUtc, timeZone: "America/New_York" });
    expect(date).toBe("2024-06-15");
    expect(venueLocalDate(endUtc, "America/New_York")).toBe("2024-06-16");
    expectCase(
      [pitched({ id: 61, gamePk: 601, date, pitches: 10, battersFaced: 3 })],
      { date: "2024-06-17" },
      {
        state: "Available",
        daysRest: 1,
        lastAppearance: "2024-06-15",
        pitches3d: 10,
        pitches7d: 10,
        battersFaced3d: 3,
        battersFaced7d: 3,
        backToBack: false,
        reasons: [],
        completeness: "complete",
      },
    );
  });

  it("counts rest in calendar days, not elapsed hours", () => {
    const startUtc = "2024-06-16T02:10:00.000Z";
    const endUtc = "2024-06-16T05:05:00.000Z";
    const date = restDate({ startUtc, endUtc, timeZone: "America/New_York" });
    expectCase(
      [pitched({ id: 62, gamePk: 602, date, pitches: 10, battersFaced: 3 })],
      { date: "2024-06-16" },
      {
        state: "Limited",
        daysRest: 0,
        lastAppearance: "2024-06-15",
        pitches3d: 10,
        pitches7d: 10,
        battersFaced3d: 3,
        battersFaced7d: 3,
        backToBack: false,
        reasons: ["pitched yesterday"],
        completeness: "complete",
      },
    );
  });

  it("counts a resumed suspended appearance on the resumed date", () => {
    const date = restDate({
      startUtc: "2024-06-15T23:00:00.000Z",
      endUtc: "2024-06-16T18:00:00.000Z",
      timeZone: "America/New_York",
      resumedOn: "2024-06-16",
    });
    expect(date).toBe("2024-06-16");
    expectCase(
      [pitched({ id: 63, gamePk: 900, date, pitches: 10, battersFaced: 3 })],
      { date: "2024-06-17" },
      {
        state: "Limited",
        daysRest: 0,
        lastAppearance: "2024-06-16",
        pitches3d: 10,
        pitches7d: 10,
        battersFaced3d: 3,
        battersFaced7d: 3,
        backToBack: false,
        reasons: ["pitched yesterday"],
        completeness: "complete",
        daysRestIds: [63],
      },
    );
  });

  it("holds out a game-one pitcher for game two of a doubleheader", () => {
    expectCase(
      [
        pitched({
          id: 81,
          gamePk: 2001,
          date: AS_OF,
          pitches: 15,
          battersFaced: 4,
          startTimeUtc: "2024-06-18T17:00:00.000Z",
        }),
      ],
      { date: AS_OF, gamePk: 2002, startTimeUtc: "2024-06-18T23:00:00.000Z" },
      {
        state: "Down",
        daysRest: 0,
        lastAppearance: AS_OF,
        pitches3d: 0,
        pitches7d: 0,
        battersFaced3d: 0,
        battersFaced7d: 0,
        backToBack: false,
        reasons: ["pitched earlier today"],
        completeness: "complete",
        daysRestIds: [81],
        pitches3dIds: [],
      },
    );
  });

  it("counts both legs of a doubleheader as two appearances that day", () => {
    expectCase(
      [
        pitched({ id: 91, gamePk: 3001, date: yesterday, pitches: 10, battersFaced: 3 }),
        pitched({ id: 92, gamePk: 3002, date: yesterday, pitches: 12, battersFaced: 4 }),
      ],
      { date: AS_OF },
      {
        state: "Limited",
        daysRest: 0,
        lastAppearance: yesterday,
        pitches3d: 22,
        pitches7d: 22,
        battersFaced3d: 7,
        battersFaced7d: 7,
        backToBack: false,
        reasons: ["pitched yesterday"],
        completeness: "complete",
        daysRestIds: [91, 92],
        pitches3dIds: [91, 92],
      },
    );
  });

  it("does not turn a missing pitch count into zero", () => {
    const result = evaluateAvailability(
      [pitched({ id: 77, gamePk: 770, date: yesterday, pitches: null, battersFaced: 4 })],
      { date: AS_OF },
      defaultRules,
    );
    expect(result.completeness).toBe("partial");
    expect(result.pitches3d).toBeNull();
    expect(result.pitches7d).toBeNull();
    expect(result.battersFaced3d).toBe(4);
    expect(result.state).toBe("Limited");
    expect(result.reasons).toContain("yesterday pitch count missing");
    expect(result.reasons).toContain("3-day pitch count missing");
    expect(result.appearanceIds.pitches3d).toEqual([77]);
  });

  it("keeps a crossed 3-day total Down when another appearance has no pitch count", () => {
    const result = evaluateAvailability(
      [
        pitched({ id: 31, gamePk: 301, date: "2024-06-15", pitches: 50, battersFaced: 4 }),
        pitched({ id: 32, gamePk: 302, date: "2024-06-16", pitches: null, battersFaced: 1 }),
      ],
      { date: AS_OF },
      defaultRules,
    );
    expect(result.state).toBe("Down");
    expect(result.reasons).toContain("50 or more pitches in the last 3 days");
    expect(result.reasons).toContain("7-day pitch count missing");
    expect(result.pitches3d).toBe(50);
    expect(result.pitches7d).toBeNull();
  });

  it("keeps 30 pitches yesterday Down when another yesterday count is missing", () => {
    const result = evaluateAvailability(
      [
        pitched({ id: 12, gamePk: 101, date: "2024-06-17", pitches: 30, battersFaced: 8 }),
        pitched({ id: 13, gamePk: 102, date: "2024-06-17", pitches: null, battersFaced: 1 }),
      ],
      { date: AS_OF },
      defaultRules,
    );
    expect(result.state).toBe("Down");
    expect(result.reasons).toContain("30 or more pitches yesterday");
    expect(result.reasons).not.toContain("yesterday pitch count missing");
    expect(result.reasons).toContain("3-day pitch count missing");
    expect(result.pitches3d).toBeNull();
  });

  it("does not count a later doubleheader game as earlier today", () => {
    const later = pitched({
      id: 82,
      gamePk: 2002,
      date: AS_OF,
      pitches: 20,
      battersFaced: 5,
      startTimeUtc: "2024-06-18T23:00:00.000Z",
    });
    const earlier = evaluateAvailability(
      [later],
      {
        date: AS_OF,
        gamePk: 2001,
        startTimeUtc: "2024-06-18T17:00:00.000Z",
      },
      defaultRules,
    );
    expect(earlier.state).toBe("Available");
    expect(earlier.reasons).not.toContain("pitched earlier today");
    const first = pitched({
      id: 81,
      gamePk: 2001,
      date: AS_OF,
      pitches: 15,
      battersFaced: 4,
      startTimeUtc: "2024-06-18T17:00:00.000Z",
    });
    const second = evaluateAvailability(
      [first],
      {
        date: AS_OF,
        gamePk: 2002,
        startTimeUtc: "2024-06-18T23:00:00.000Z",
      },
      defaultRules,
    );
    expect(second.state).toBe("Down");
    expect(second.reasons).toContain("pitched earlier today");
  });

  it("counts a same-day game as Down when the start order is unknown", () => {
    const result = evaluateAvailability(
      [pitched({ id: 81, gamePk: 2001, date: AS_OF, pitches: 15, battersFaced: 4 })],
      { date: AS_OF, gamePk: 2002 },
      defaultRules,
    );
    expect(result.state).toBe("Down");
    expect(result.reasons).toContain("pitched in another game today, start order unknown");
  });

  it("counts equal start times as an unknown order", () => {
    const result = evaluateAvailability(
      [
        pitched({
          id: 83,
          gamePk: 2001,
          date: AS_OF,
          pitches: 12,
          battersFaced: 4,
          startTimeUtc: "2024-06-18T17:00:00.000Z",
        }),
      ],
      { date: AS_OF, gamePk: 2002, startTimeUtc: "2024-06-18T17:00:00.000Z" },
      defaultRules,
    );
    expect(result.state).toBe("Down");
    expect(result.reasons).toContain("pitched in another game today, start order unknown");
  });

  it("does not let a negative pitch count cancel a Down total", () => {
    const result = evaluateAvailability(
      [
        pitched({ id: 41, gamePk: 401, date: "2024-06-17", pitches: 40, battersFaced: 8 }),
        pitched({ id: 42, gamePk: 402, date: "2024-06-17", pitches: -20, battersFaced: 1 }),
      ],
      { date: AS_OF },
      defaultRules,
    );
    expect(result.state).toBe("Down");
    expect(result.reasons).toContain("30 or more pitches yesterday");
    expect(result.pitches3d).toBeNull();
  });

  it("ignores the as-of game itself", () => {
    expectCase(
      [pitched({ id: 88, gamePk: 880, date: AS_OF, pitches: 40, battersFaced: 10 })],
      { date: AS_OF, gamePk: 880 },
      {
        state: "Available",
        daysRest: null,
        lastAppearance: null,
        pitches3d: 0,
        pitches7d: 0,
        battersFaced3d: 0,
        battersFaced7d: 0,
        backToBack: false,
        reasons: [],
        completeness: "complete",
      },
    );
  });
});

describe("rules around the board", () => {
  it("marks a start within 3 days as short rest and the day before that as not", () => {
    expect(isShortRestStart("2024-06-15", AS_OF, defaultRules)).toBe(true);
    expect(isShortRestStart("2024-06-18", AS_OF, defaultRules)).toBe(true);
    expect(isShortRestStart("2024-06-14", AS_OF, defaultRules)).toBe(false);
  });

  it("bins season appearances into low, medium, and high", () => {
    expect(sampleConfidence(0, defaultRules)).toBe("low");
    expect(sampleConfidence(4, defaultRules)).toBe("low");
    expect(sampleConfidence(5, defaultRules)).toBe("medium");
    expect(sampleConfidence(14, defaultRules)).toBe("medium");
    expect(sampleConfidence(15, defaultRules)).toBe("high");
  });
});

function rank(state: AvailabilityState): number {
  switch (state) {
    case "Available":
      return 0;
    case "Limited":
      return 1;
    case "Down":
      return 2;
    default: {
      const never: never = state;
      return never;
    }
  }
}

const appearanceArb = fc.record({
  id: fc.integer({ min: 1, max: 10000 }),
  gamePk: fc.integer({ min: 1, max: 5000 }),
  date: fc
    .integer({ min: 1, max: 28 })
    .map((dayOfMonth) => `2024-06-${String(dayOfMonth).padStart(2, "0")}`),
  pitches: fc.oneof(fc.constant(null), fc.integer({ min: 0, max: 80 })),
  battersFaced: fc.oneof(fc.constant(null), fc.integer({ min: 0, max: 30 })),
  isStarter: fc.boolean(),
});

describe("availability properties", () => {
  it("adding any appearance never makes the state more available", () => {
    const base = [pitched({ id: 1, gamePk: 1, date: "2024-06-15", pitches: 50, battersFaced: 4 })];
    const asOf = { date: "2024-06-18" };
    fc.assert(
      fc.property(appearanceArb, (extra) => {
        const before = evaluateAvailability(base, asOf, defaultRules);
        const after = evaluateAvailability(
          [...base, { ...extra, id: extra.id + 50000 }],
          asOf,
          defaultRules,
        );
        expect(rank(after.state)).toBeGreaterThanOrEqual(rank(before.state));
      }),
    );
  });

  it("more pitches never increases availability", () => {
    fc.assert(
      fc.property(
        fc.array(appearanceArb, { maxLength: 6 }),
        fc.integer({ min: 0, max: 5 }),
        fc.integer({ min: 1, max: 40 }),
        (appearances, index, extra) => {
          if (appearances.length === 0) {
            return;
          }
          const asOf = { date: "2024-07-01" };
          const before = evaluateAvailability(appearances, asOf, defaultRules);
          const target = index % appearances.length;
          const targetRow = appearances[target];
          if (!targetRow) {
            return;
          }
          const added: EngineAppearance = {
            ...targetRow,
            id: targetRow.id + 100000,
            gamePk: targetRow.gamePk + 100000,
            pitches: extra % 2 === 0 ? null : (targetRow.pitches ?? 0) + extra,
          };
          const after = evaluateAvailability([...appearances, added], asOf, defaultRules);
          expect(rank(after.state)).toBeGreaterThanOrEqual(rank(before.state));
        },
      ),
    );
  });

  it("a later as-of date never decreases rest", () => {
    fc.assert(
      fc.property(
        fc.array(appearanceArb, { maxLength: 5 }),
        fc.integer({ min: 1, max: 27 }),
        fc.integer({ min: 0, max: 10 }),
        (appearances, dayOfMonth, shift) => {
          const earlier = `2024-06-${String(dayOfMonth).padStart(2, "0")}`;
          const later = `2024-06-${String(Math.min(28, dayOfMonth + shift)).padStart(2, "0")}`;
          const past = appearances.filter((row) => row.date < earlier);
          const before = evaluateAvailability(past, { date: earlier }, defaultRules);
          const after = evaluateAvailability(past, { date: later }, defaultRules);
          if (before.daysRest === null) {
            return;
          }
          expect(after.daysRest).not.toBeNull();
          expect(after.daysRest ?? 0).toBeGreaterThanOrEqual(before.daysRest);
        },
      ),
    );
  });

  it("stays monotonic for every integer pitch count, including negatives", () => {
    const base = [pitched({ id: 1, gamePk: 1, date: "2024-06-15", pitches: 50, battersFaced: 4 })];
    const asOf = { date: "2024-06-18" };
    fc.assert(
      fc.property(fc.integer(), (pitches) => {
        const before = evaluateAvailability(base, asOf, defaultRules);
        const after = evaluateAvailability(
          [
            ...base,
            {
              id: 900000,
              gamePk: 900000,
              date: "2024-06-16",
              pitches,
              battersFaced: 1,
              isStarter: false,
            },
          ],
          asOf,
          defaultRules,
        );
        expect(rank(after.state)).toBeGreaterThanOrEqual(rank(before.state));
      }),
    );
  });

  it("verdicts are monotonic in workload", () => {
    fc.assert(
      fc.property(
        fc.array(appearanceArb, { maxLength: 6 }),
        fc.integer({ min: 0, max: 5 }),
        fc.integer({ min: 1, max: 20 }),
        fc.boolean(),
        (appearances, index, extra, useBatters) => {
          if (appearances.length === 0) {
            return;
          }
          const asOf = { date: "2024-07-01" };
          const before = evaluateAvailability(appearances, asOf, defaultRules);
          const target = index % appearances.length;
          const next = appearances.map((row, rowIndex) => {
            if (rowIndex !== target) {
              return row;
            }
            if (useBatters) {
              return row.battersFaced === null
                ? row
                : { ...row, battersFaced: row.battersFaced + extra };
            }
            return row.pitches === null ? row : { ...row, pitches: row.pitches + extra };
          });
          const after = evaluateAvailability(next, asOf, defaultRules);
          expect(rank(after.state)).toBeGreaterThanOrEqual(rank(before.state));
        },
      ),
    );
  });
});

describe("rules module purity", () => {
  it("imports nothing with I/O and does not read the clock", () => {
    const dir = path.join(repoRoot(), "api/src/rules");
    const files = readdirSync(dir).filter((file) => file.endsWith(".ts"));
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      const source = readFileSync(path.join(dir, file), "utf8");
      expect(source).not.toMatch(/node:(fs|net|http|https|dns)/);
      expect(source).not.toMatch(/from ["'](fs|net|pg|graphql)["']/);
      expect(source).not.toMatch(/Date\.now/);
      expect(source).not.toMatch(/process\.env/);
    }
  });
});
