import { describe, expect, it } from "vitest";
import { CLUB_TEAM_ID, DESK_BOARD_DATE, SEASON_MIN } from "../src/config.js";
import { DeskMemoryRepository } from "../src/repository/desk-memory.js";
import type { BoardRow } from "../src/rules/board.js";
import { activeRosterDelta, diffBoards, previousClubDate } from "../src/rules/changed.js";
import type { HeaderGame } from "../src/rules/header.js";
import { boardRows, defaultRules, resolveAsOf } from "../src/rules/index.js";
import { loadClubPitchers } from "../src/scorecard/score.js";
import { buildDeskCard } from "../src/seed/desk.js";

function row(
  personId: number,
  name: string,
  state: BoardRow["state"],
  reasons: string[],
): BoardRow {
  return {
    personId,
    name,
    state,
    daysRest: 1,
    lastAppearance: "2024-06-01",
    pitches3d: 0,
    pitches7d: 0,
    battersFaced3d: 0,
    battersFaced7d: 0,
    backToBack: false,
    reasons,
    confidence: "high",
    completeness: "complete",
    appearanceIds: {
      daysRest: [],
      pitches3d: [],
      pitches7d: [],
      battersFaced3d: [],
      battersFaced7d: [],
    },
  };
}

describe("diffBoards", () => {
  it("splits a fixture pair into more available, less available, and roster changes", () => {
    const previous = [
      row(1, "Ada", "Down", ["30 or more pitches yesterday"]),
      row(2, "Bea", "Available", []),
      row(4, "Dee", "Limited", ["pitched yesterday"]),
    ];
    const today = [
      row(1, "Ada", "Limited", ["pitched yesterday"]),
      row(2, "Bea", "Down", ["pitched earlier today"]),
      row(3, "Cy", "Available", []),
    ];
    const changes = diffBoards({
      today,
      previous,
      added: [{ personId: 3, name: "Cy", status: "Active" }],
      removed: [{ personId: 4, name: "Dee", status: "Injured 10-Day" }],
    });
    expect(changes).toEqual([
      {
        bucket: "more",
        personId: 1,
        name: "Ada",
        reason: "30 or more pitches yesterday",
      },
      {
        bucket: "less",
        personId: 2,
        name: "Bea",
        reason: "pitched earlier today",
      },
      {
        bucket: "roster",
        personId: 3,
        name: "Cy",
        reason: "added, Active",
      },
      {
        bucket: "roster",
        personId: 4,
        name: "Dee",
        reason: "removed, Injured 10-Day",
      },
    ]);
  });
});

describe("previousClubDate", () => {
  const club = 1;
  const games = [
    { officialDate: "2024-06-01", status: "Final", homeTeamId: 1, awayTeamId: 2 },
    { officialDate: "2024-06-02", status: "Postponed", homeTeamId: 1, awayTeamId: 2 },
    { officialDate: "2024-06-04", status: "Final", homeTeamId: 2, awayTeamId: 9 },
  ];

  it("skips an off day and a postponed game", () => {
    expect(previousClubDate(games, club, "2024-06-03")).toBe("2024-06-01");
    expect(previousClubDate(games, club, "2024-06-04")).toBe("2024-06-01");
  });

  it("ignores another club's game", () => {
    expect(previousClubDate(games, club, "2024-06-05")).toBe("2024-06-01");
  });
});

describe("desk what changed", () => {
  it("compares the board date with the previous club game", async () => {
    const repo = new DeskMemoryRepository(buildDeskCard());
    const games = await repo.listTeamGames(CLUB_TEAM_ID, `${SEASON_MIN}-01-01`, DESK_BOARD_DATE);
    const previousDate = previousClubDate(games, CLUB_TEAM_ID, DESK_BOARD_DATE);
    expect(previousDate).toBe("2024-06-17");
    const todayPitchers = await loadClubPitchers(repo, CLUB_TEAM_ID, DESK_BOARD_DATE);
    const previousPitchers = await loadClubPitchers(repo, CLUB_TEAM_ID, previousDate ?? "");
    const todayGames = await repo.listGamesByDate(DESK_BOARD_DATE);
    const previousGames = await repo.listGamesByDate(previousDate ?? "");
    const toHeader = (dateGames: typeof todayGames): HeaderGame[] =>
      dateGames
        .filter((game) => game.homeTeamId === CLUB_TEAM_ID || game.awayTeamId === CLUB_TEAM_ID)
        .map((game) => ({
          gamePk: game.gamePk,
          status: game.status,
          doubleheaderFlag: game.doubleheaderFlag,
          startTimeUtc: game.startTimeUtc,
          venueName: game.venueName,
          homeTeamId: game.homeTeamId,
          awayTeamId: game.awayTeamId,
          homeAbbrev: "",
          awayAbbrev: "",
          homeProbable: null,
          awayProbable: null,
        }));
    const todayRows = boardRows(
      todayPitchers,
      resolveAsOf(DESK_BOARD_DATE, CLUB_TEAM_ID, toHeader(todayGames)),
      defaultRules,
    );
    const previousRows = boardRows(
      previousPitchers,
      resolveAsOf(previousDate ?? "", CLUB_TEAM_ID, toHeader(previousGames)),
      defaultRules,
    );
    const todayStints = await repo.listRosterStints(CLUB_TEAM_ID, DESK_BOARD_DATE);
    const previousStints = await repo.listRosterStints(CLUB_TEAM_ID, previousDate ?? "");
    const names = new Map<number, string>();
    for (const pitcher of [...todayPitchers, ...previousPitchers]) {
      names.set(pitcher.personId, pitcher.name);
    }
    const delta = activeRosterDelta(previousStints, todayStints, names);
    const changes = diffBoards({
      today: todayRows,
      previous: previousRows,
      added: delta.added,
      removed: delta.removed,
    });
    expect(changes.map((row) => `${row.bucket} ${row.name}: ${row.reason}`)).toEqual([
      "more Bea: pitched in another game today, start order unknown",
      "less Cy: 30 or more pitches yesterday",
    ]);
  });
});
