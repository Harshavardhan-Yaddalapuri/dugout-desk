import { describe, expect, it } from "vitest";
import { assumptionLines } from "../src/rules/assumptions.js";
import { boardRows } from "../src/rules/board.js";
import { defaultRules, parseRules, RulesError } from "../src/rules/defaults.js";

const AS_OF = { date: "2024-06-18" };

const roster = [
  {
    personId: 1,
    name: "Ace",
    role: "reliever" as const,
    onActiveRoster: true,
    seasonAppearances: 0,
    lastStartDate: null,
    appearances: [],
  },
  {
    personId: 2,
    name: "Bea",
    role: "reliever" as const,
    onActiveRoster: true,
    seasonAppearances: 6,
    lastStartDate: null,
    appearances: [
      {
        id: 20,
        gamePk: 200,
        date: "2024-06-17",
        pitches: 10,
        battersFaced: 3,
        isStarter: false,
      },
    ],
  },
  {
    personId: 3,
    name: "Cy",
    role: "reliever" as const,
    onActiveRoster: true,
    seasonAppearances: 15,
    lastStartDate: null,
    appearances: [
      {
        id: 30,
        gamePk: 300,
        date: "2024-06-17",
        pitches: 30,
        battersFaced: 8,
        isStarter: false,
      },
    ],
  },
  {
    personId: 4,
    name: "Dee",
    role: "reliever" as const,
    onActiveRoster: true,
    seasonAppearances: 4,
    lastStartDate: null,
    appearances: [
      {
        id: 40,
        gamePk: 400,
        date: "2024-06-15",
        pitches: 49,
        battersFaced: 4,
        isStarter: false,
      },
    ],
  },
  {
    personId: 5,
    name: "Eve",
    role: "reliever" as const,
    onActiveRoster: true,
    seasonAppearances: 5,
    lastStartDate: null,
    appearances: [
      {
        id: 50,
        gamePk: 500,
        date: "2024-06-15",
        pitches: 50,
        battersFaced: 4,
        isStarter: false,
      },
    ],
  },
  {
    personId: 6,
    name: "Flo",
    role: "starter" as const,
    onActiveRoster: true,
    seasonAppearances: 10,
    lastStartDate: "2024-06-14",
    appearances: [
      {
        id: 60,
        gamePk: 600,
        date: "2024-06-14",
        pitches: 90,
        battersFaced: 20,
        isStarter: true,
      },
    ],
  },
  {
    personId: 7,
    name: "Gus",
    role: "starter" as const,
    onActiveRoster: true,
    seasonAppearances: 16,
    lastStartDate: "2024-06-15",
    appearances: [
      {
        id: 70,
        gamePk: 700,
        date: "2024-06-15",
        pitches: 10,
        battersFaced: 3,
        isStarter: true,
      },
    ],
  },
  {
    personId: 8,
    name: "Hal",
    role: "reliever" as const,
    onActiveRoster: false,
    seasonAppearances: 9,
    lastStartDate: null,
    appearances: [],
  },
];

describe("rules config", () => {
  it("accepts the defaults and rejects a bad cutoff", () => {
    expect(parseRules(defaultRules)).toEqual(defaultRules);
    expect(() => parseRules({ ...defaultRules, downPitches3d: -1 })).toThrow(RulesError);
    expect(() => parseRules({ ...defaultRules, downPitches3d: -1 })).toThrow(
      /downPitches3d must be a non-negative integer/,
    );
    expect(() => parseRules({ ...defaultRules, limitedBatters3d: 1.5 })).toThrow(
      /limitedBatters3d must be a non-negative integer/,
    );
    expect(() => parseRules({ ...defaultRules, confidenceLowBelow: 20 })).toThrow(
      /confidenceLowBelow must be <= confidenceHighAt/,
    );
    expect(() => parseRules(null)).toThrow(/rules must be an object/);
    expect(() => parseRules({ ...defaultRules, extra: 1 })).toThrow(RulesError);
    expect(() => parseRules({ ...defaultRules, extra: 1 })).toThrow(/unknown rule extra/);
  });

  it("lists every cutoff in the footer lines", () => {
    const lines = assumptionLines(defaultRules);
    expect(lines[0]).toBe("These are dugout-desk defaults, not MLB rules.");
    expect(lines.join("\n")).toContain("50 or more pitches in 3 days");
    expect(lines.join("\n")).toContain("30 or more pitches yesterday");
    expect(lines.join("\n")).toContain("75 or more pitches in 7 days");
    expect(lines.join("\n")).toContain("12 or more batters faced in 3 days");
  });
});

describe("board snapshot", () => {
  it("orders the fixed date and changes only the row the cutoff moves", () => {
    const base = boardRows(roster, AS_OF, defaultRules);
    expect(base.map((row) => row.personId)).toEqual([1, 7, 4, 2, 5, 3]);
    expect(base.map((row) => [row.personId, row.state, row.reasons])).toEqual([
      [1, "Available", []],
      [7, "Available", []],
      [4, "Available", []],
      [2, "Limited", ["pitched yesterday"]],
      [5, "Down", ["50 or more pitches in the last 3 days"]],
      [3, "Down", ["30 or more pitches yesterday"]],
    ]);
    expect(base.find((row) => row.personId === 1)).toMatchObject({
      daysRest: null,
      pitches3d: 0,
      confidence: "low",
    });
    expect(base.find((row) => row.personId === 7)).toMatchObject({
      daysRest: 2,
      pitches7d: 10,
      confidence: "high",
    });
    expect(base.find((row) => row.personId === 4)).toMatchObject({ pitches3d: 49, daysRest: 2 });
    expect(base.find((row) => row.personId === 2)).toMatchObject({
      confidence: "medium",
      pitches3d: 10,
    });
    expect(base.find((row) => row.personId === 5)).toMatchObject({
      confidence: "medium",
      pitches3d: 50,
    });

    const tweaked = boardRows(roster, AS_OF, parseRules({ ...defaultRules, downPitches3d: 51 }));
    const changed = base
      .map((row) => row.personId)
      .filter((personId) => {
        const left = base.find((row) => row.personId === personId);
        const right = tweaked.find((row) => row.personId === personId);
        return JSON.stringify(left) !== JSON.stringify(right);
      });
    expect(changed).toEqual([5]);
    expect(tweaked.find((row) => row.personId === 5)).toMatchObject({
      state: "Available",
      reasons: [],
      pitches3d: 50,
    });
    expect(tweaked.map((row) => row.personId)).toEqual([1, 7, 4, 5, 2, 3]);
  });
});
