import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { CLUB_TEAM_ID } from "../src/config.js";
import type { Appearance, Game, RosterStint } from "../src/domain/types.js";
import { repoRoot } from "../src/paths.js";
import { readReportBody } from "../src/reports/report.js";
import { DeskMemoryRepository } from "../src/repository/desk-memory.js";
import type { BoardPitcher } from "../src/rules/board.js";
import { boardRows } from "../src/rules/board.js";
import { previousClubDate } from "../src/rules/changed.js";
import { defaultRules } from "../src/rules/defaults.js";
import { howText } from "../src/rules/how.js";
import {
  rollup,
  rulesHash,
  type ScorecardReport,
  scorecardHeadline,
  scorePitcherGame,
  scoreRange,
} from "../src/scorecard/score.js";
import { buildDeskCard, type DeskCard } from "../src/seed/desk.js";

const BOARD_SENTENCE = "The live board counts an unknown or equal same-day start as pitched today.";
const SCORE_SENTENCE = "The scorecard counts only a known, strictly earlier same-day start.";

const MAY_1 = {
  date: "2024-05-01",
  gamePk: 5001,
  startTimeUtc: "2024-05-01T17:00:00.000Z",
};

function game(gamePk: number, officialDate: string, startTimeUtc: string | null): Game {
  return {
    gamePk,
    officialDate,
    season: 2024,
    gameType: "R",
    homeTeamId: 1,
    awayTeamId: 2,
    startTimeUtc,
    venueId: 500,
    venueName: null,
    homeProbableId: null,
    awayProbableId: null,
    status: "Final",
    doubleheaderFlag: "N",
    resumedFromPk: null,
    confidencePadding: false,
  };
}

function appearance(id: number, gamePk: number, isStarter: boolean, pitches: number): Appearance {
  return {
    id,
    gamePk,
    personId: 903,
    teamId: 1,
    sequence: 1,
    isStarter,
    innings: null,
    battersFaced: 4,
    pitches,
    runs: null,
    earnedRuns: null,
  };
}

function cardWith903(sameDay: { startTimeUtc: string | null } | null): DeskCard {
  const card = buildDeskCard();
  const sample = card.rosterStints[0];
  if (!sample) {
    throw new Error("desk card has no roster stint");
  }
  const stint: RosterStint = {
    ...sample,
    id: 9030,
    personId: 903,
    fromDate: "2023-01-01",
    toDate: null,
    rosterType: "active",
  };
  const games = [
    ...card.games,
    game(8601, "2024-04-01", "2024-04-01T17:00:00.000Z"),
    game(8602, "2024-04-30", "2024-04-30T17:00:00.000Z"),
  ];
  const appearances = [
    ...card.appearances,
    appearance(8601, 8601, true, 80),
    appearance(8602, 8602, false, 40),
  ];
  if (sameDay) {
    const otherClub = game(8701, "2024-05-01", sameDay.startTimeUtc);
    games.push({ ...otherClub, homeTeamId: 8, awayTeamId: 9 });
    appearances.push(appearance(8701, 8701, true, 10));
  }
  return {
    ...card,
    people: [
      ...card.people,
      {
        id: 903,
        fullName: "Late",
        bats: "R",
        throws: "R",
        primaryPosition: "P",
        debut: "2023-04-01",
      },
    ],
    games,
    appearances,
    rosterStints: [...card.rosterStints, stint],
  };
}

async function may1(card: DeskCard) {
  const entries = await scoreRange(new DeskMemoryRepository(card), {
    clubId: CLUB_TEAM_ID,
    from: MAY_1.date,
    to: MAY_1.date,
    rules: defaultRules,
  });
  const report = rollup(entries, {
    from: MAY_1.date,
    to: MAY_1.date,
    rulesHash: rulesHash(defaultRules),
  });
  return { entries, report };
}

describe("M1 strict scorecard membership", () => {
  it("leaves a long-rest starter off game 5001", async () => {
    const { entries, report } = await may1(cardWith903(null));
    expect(entries.some((row) => row.personId === 903)).toBe(false);
    expect(entries.some((row) => row.gamePk === 5001)).toBe(true);
    expect(report.hits).toBe(1);
    expect(report.misses).toBe(1);
  });

  it.each([
    ["2024-05-01T23:30:00.000Z", "later"],
    ["2024-05-01T17:00:00.000Z", "equal"],
    [null, "unknown"],
  ] as const)("ignores a same-day start that is %s (%s)", async (startTimeUtc, _label) => {
    const { entries, report } = await may1(cardWith903({ startTimeUtc }));
    expect(entries.some((row) => row.personId === 903)).toBe(false);
    expect(report.hits).toBe(1);
    expect(report.misses).toBe(1);
  });

  it("counts a same-day start that is known and strictly earlier", async () => {
    const { entries } = await may1(cardWith903({ startTimeUtc: "2024-05-01T12:00:00.000Z" }));
    expect(entries.some((row) => row.personId === 903 && row.gamePk === 5001)).toBe(true);
  });

  it("does not let a later same-day relief outing change the verdict", () => {
    const entry = scorePitcherGame({
      pitcher: {
        personId: 904,
        name: "Night",
        onActiveRoster: true,
        seasonAppearances: 1,
        appearances: [
          {
            id: 1,
            gamePk: 8702,
            date: "2024-05-01",
            pitches: 40,
            battersFaced: 10,
            isStarter: false,
            startTimeUtc: "2024-05-01T23:30:00.000Z",
          },
        ],
      },
      game: MAY_1,
      appeared: null,
      rules: defaultRules,
    });
    expect(entry.verdict).toBe("Available");
    expect(entry.outcome).toBe("unjudged");
  });

  it("keeps a later same-day start on the live board", () => {
    const pitcher: BoardPitcher = {
      personId: 903,
      name: "Late",
      onActiveRoster: true,
      seasonAppearances: 2,
      appearances: [
        {
          id: 1,
          gamePk: 8601,
          date: "2024-04-01",
          pitches: 80,
          battersFaced: 20,
          isStarter: true,
          startTimeUtc: "2024-04-01T17:00:00.000Z",
        },
        {
          id: 2,
          gamePk: 8701,
          date: "2024-05-01",
          pitches: 10,
          battersFaced: 4,
          isStarter: true,
          startTimeUtc: "2024-05-01T23:30:00.000Z",
        },
      ],
    };
    const rows = boardRows(
      [pitcher],
      { date: MAY_1.date, gamePk: MAY_1.gamePk, startTimeUtc: MAY_1.startTimeUtc },
      defaultRules,
    );
    expect(rows.map((row) => row.personId)).toEqual([903]);
  });
});

describe("m1 headline plurals", () => {
  function report(hits: number, misses: number): ScorecardReport {
    const n = hits + misses;
    return {
      from: "2024-05-01",
      to: "2024-05-01",
      rulesHash: "abc",
      hits,
      misses,
      n,
      accuracy: n === 0 ? null : (hits / n).toFixed(3),
      available: { calls: 0, appeared: 0 },
      limited: { calls: 0, appeared: 0 },
      incomplete: 0,
      months: [],
      entries: [],
    };
  }

  it("uses the singular for one hit or one miss", () => {
    expect(scorecardHeadline(report(0, 0))).toContain("0 hits, 0 misses");
    expect(scorecardHeadline(report(1, 0))).toContain("1 hit, 0 misses");
    expect(scorecardHeadline(report(0, 1))).toContain("0 hits, 1 miss");
    expect(scorecardHeadline(report(2, 1))).toContain("2 hits, 1 miss");
    expect(scorecardHeadline(report(1, 2))).toContain("1 hit, 2 misses");
  });
});

describe("m2 json media type", () => {
  async function read(contentType: string) {
    return readReportBody({
      url: "http://127.0.0.1:3000/api/report",
      headers: new Headers({ "content-type": contentType }),
      body: new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode("{}"));
          controller.close();
        },
      }),
    });
  }

  it("rejects application/jsonx and accepts charset and uppercase", async () => {
    const jsonx = await read("application/jsonx");
    expect(jsonx.ok).toBe(false);
    if (!jsonx.ok) {
      expect(jsonx.status).toBe(415);
    }
    const charset = await read("application/json; charset=utf-8");
    expect(charset.ok).toBe(true);
    const upper = await read("Application/JSON; charset=UTF-8");
    expect(upper.ok).toBe(true);
  });
});

describe("m3 previous game skips padding", () => {
  it("ignores confidence-padding games and still uses 2024-06-17", () => {
    const games = buildDeskCard().games;
    expect(previousClubDate(games, CLUB_TEAM_ID, "2024-04-30")).toBeNull();
    expect(previousClubDate(games, CLUB_TEAM_ID, "2024-06-18")).toBe("2024-06-17");
  });
});

describe("m4 board and scorecard same-day sentences", () => {
  it("states both rules on /how and in the glossary", () => {
    const how = howText(defaultRules);
    const glossary = readFileSync(path.join(repoRoot(), "docs/glossary.md"), "utf8");
    expect(how).toContain(BOARD_SENTENCE);
    expect(how).toContain(SCORE_SENTENCE);
    expect(glossary).toContain(BOARD_SENTENCE);
    expect(glossary).toContain(SCORE_SENTENCE);
  });
});
