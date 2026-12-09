import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { CLUB_TEAM_ID } from "../src/config.js";
import { repoRoot } from "../src/paths.js";
import { DeskMemoryRepository } from "../src/repository/desk-memory.js";
import type { BoardPitcher } from "../src/rules/board.js";
import { defaultRules, parseRules } from "../src/rules/defaults.js";
import {
  canonicalScorecard,
  classifyOutcome,
  mergeEntries,
  rollup,
  rulesHash,
  type ScorecardEntry,
  scorePitcherGame,
  scoreRange,
} from "../src/scorecard/score.js";
import { buildDeskCard } from "../src/seed/desk.js";

const GAME_1 = {
  gamePk: 1,
  date: "2024-05-02",
  startTimeUtc: "2024-05-02T17:00:00.000Z",
};
const GAME_2 = {
  gamePk: 2,
  date: "2024-05-02",
  startTimeUtc: "2024-05-02T23:00:00.000Z",
};

function pitcher(appearances: BoardPitcher["appearances"]): BoardPitcher {
  return {
    personId: 106,
    name: "Twin",
    onActiveRoster: true,
    seasonAppearances: appearances.length,
    appearances,
  };
}

describe("classifyOutcome", () => {
  it.each([
    ["Down", "complete", true, "miss"],
    ["Down", "complete", false, "hit"],
    ["Limited", "complete", true, "unjudged"],
    ["Limited", "complete", false, "unjudged"],
    ["Available", "complete", true, "unjudged"],
    ["Available", "complete", false, "unjudged"],
    ["Down", "partial", true, "incomplete"],
    ["Down", "partial", false, "incomplete"],
    ["Limited", "partial", true, "incomplete"],
    ["Available", "partial", false, "incomplete"],
  ] as const)("%s %s appeared=%s is %s", (state, completeness, appeared, outcome) => {
    expect(classifyOutcome({ state, completeness, appeared })).toBe(outcome);
  });
});

describe("scorePitcherGame", () => {
  it("calls game 2 Down when the pitcher threw game 1 of a doubleheader and did not appear", () => {
    const entry = scorePitcherGame({
      pitcher: pitcher([
        {
          id: 11,
          gamePk: GAME_1.gamePk,
          date: GAME_1.date,
          pitches: 15,
          battersFaced: 4,
          isStarter: false,
          startTimeUtc: GAME_1.startTimeUtc,
        },
      ]),
      game: GAME_2,
      appeared: null,
      rules: defaultRules,
    });
    expect(entry.verdict).toBe("Down");
    expect(entry.drivingRule).toBe("pitched-earlier-today");
    expect(entry.appeared).toBe(false);
    expect(entry.pitches).toBeNull();
    expect(entry.outcome).toBe("hit");
    expect(entry.rulesHash).toBe(rulesHash(defaultRules));
  });
});

describe("rules hash", () => {
  it("changes with a threshold and keeps the previous entries", () => {
    const original = scorePitcherGame({
      pitcher: pitcher([]),
      game: GAME_2,
      appeared: null,
      rules: defaultRules,
    });
    const changedRules = parseRules({ ...defaultRules, downPitchesYesterday: 99 });
    const changed = scorePitcherGame({
      pitcher: pitcher([]),
      game: GAME_2,
      appeared: null,
      rules: changedRules,
    });
    expect(changed.rulesHash).not.toBe(original.rulesHash);
    const stored = mergeEntries([original], [changed]);
    expect(stored).toHaveLength(2);
    expect(stored.find((row) => row.rulesHash === original.rulesHash)?.verdict).toBe(
      original.verdict,
    );
    expect(stored.find((row) => row.rulesHash === changed.rulesHash)?.rulesHash).toBe(
      changed.rulesHash,
    );
  });
});

describe("fixture replay", () => {
  it("scores the May fixture dates into one hit, one miss, one incomplete, and a doubleheader", async () => {
    const repo = new DeskMemoryRepository(buildDeskCard());
    const entries = await scoreRange(repo, {
      clubId: CLUB_TEAM_ID,
      from: "2024-05-01",
      to: "2024-05-02",
      rules: defaultRules,
    });
    const by = (personId: number, gamePk: number) => {
      const row = entries.find((entry) => entry.personId === personId && entry.gamePk === gamePk);
      expect(row).toBeDefined();
      return row as ScorecardEntry;
    };
    expect(by(101, 5001).outcome).toBe("hit");
    expect(by(101, 5001).drivingRule).toBe("down-pitches-yesterday");
    expect(by(102, 5001).outcome).toBe("miss");
    expect(by(102, 5001).appeared).toBe(true);
    expect(by(102, 5001).pitches).toBe(12);
    expect(by(103, 5001).outcome).toBe("incomplete");
    expect(by(104, 5001).outcome).toBe("unjudged");
    expect(by(104, 5001).verdict).toBe("Available");
    expect(by(104, 5001).appeared).toBe(true);
    expect(by(105, 5001).outcome).toBe("unjudged");
    expect(by(105, 5001).verdict).toBe("Limited");
    expect(by(106, 5101).outcome).toBe("unjudged");
    expect(by(106, 5102).outcome).toBe("hit");
    expect(by(106, 5102).drivingRule).toBe("pitched-earlier-today");
    const report = rollup(entries, {
      from: "2024-05-01",
      to: "2024-05-02",
      rulesHash: rulesHash(defaultRules),
    });
    expect(report.hits).toBe(2);
    expect(report.misses).toBe(1);
    expect(report.n).toBe(3);
    expect(report.accuracy).toBe("0.667");
    expect(report.available).toEqual({ calls: 23, appeared: 2 });
    expect(report.limited).toEqual({ calls: 1, appeared: 0 });
    expect(report.incomplete).toBe(1);
    expect(report.months).toEqual([
      { month: "2024-05", hits: 2, misses: 1, n: 3, accuracy: "0.667" },
    ]);
    const text = canonicalScorecard(report);
    expect(text.endsWith("\n")).toBe(true);
    const committed = readFileSync(path.join(repoRoot(), "results/scorecard-p3.json"), "utf8");
    expect(text).toBe(committed);
  });
});
