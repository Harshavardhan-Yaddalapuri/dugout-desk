import { describe, expect, it } from "vitest";
import { evaluateAvailability } from "../src/rules/availability.js";
import { type BoardPitcher, boardRows } from "../src/rules/board.js";
import { defaultRules } from "../src/rules/defaults.js";
import { type HeaderGame, resolveAsOf } from "../src/rules/header.js";

const AS_OF = "2024-06-18";

function pitcher(partial: Partial<BoardPitcher> & Pick<BoardPitcher, "personId">): BoardPitcher {
  return {
    name: `P${partial.personId}`,
    onActiveRoster: true,
    seasonAppearances: 1,
    appearances: [],
    ...partial,
  };
}

function game(partial: Partial<HeaderGame> & Pick<HeaderGame, "gamePk">): HeaderGame {
  return {
    status: "Scheduled",
    doubleheaderFlag: "Y",
    startTimeUtc: "2024-06-18T17:00:00.000Z",
    venueName: "Home Park",
    homeTeamId: 1,
    awayTeamId: 2,
    homeAbbrev: "HOM",
    awayAbbrev: "AWY",
    homeProbable: null,
    awayProbable: null,
    ...partial,
  };
}

describe("starts after the as-of date", () => {
  it("keeps a reliever whose only start is in the future", () => {
    const rows = boardRows(
      [
        pitcher({
          personId: 9,
          appearances: [
            {
              id: 90,
              gamePk: 900,
              date: "2024-06-20",
              pitches: 80,
              battersFaced: 20,
              isStarter: true,
            },
          ],
        }),
      ],
      { date: AS_OF },
      defaultRules,
    );
    expect(rows.map((row) => row.personId)).toEqual([9]);
  });

  it("keeps a short-rest starter when a later start is also stored", () => {
    const rows = boardRows(
      [
        pitcher({
          personId: 10,
          appearances: [
            {
              id: 100,
              gamePk: 1000,
              date: "2024-06-16",
              pitches: 70,
              battersFaced: 18,
              isStarter: true,
            },
            {
              id: 101,
              gamePk: 1001,
              date: "2024-06-21",
              pitches: 80,
              battersFaced: 20,
              isStarter: true,
            },
          ],
        }),
      ],
      { date: AS_OF },
      defaultRules,
    );
    expect(rows.map((row) => row.personId)).toEqual([10]);
  });
});

describe("board as-of game", () => {
  it("matches the engine when the page resolves the next doubleheader leg", () => {
    const appearance = {
      id: 81,
      gamePk: 2001,
      date: AS_OF,
      pitches: 15,
      battersFaced: 4,
      isStarter: false,
      startTimeUtc: "2024-06-18T17:00:00.000Z",
    };
    const games = [
      game({ gamePk: 2001, startTimeUtc: "2024-06-18T17:00:00.000Z", status: "Final" }),
      game({ gamePk: 2002, startTimeUtc: "2024-06-18T23:00:00.000Z", status: "Scheduled" }),
    ];
    const asOf = resolveAsOf(AS_OF, 1, games);
    const fromBoard = boardRows(
      [pitcher({ personId: 11, appearances: [appearance] })],
      asOf,
      defaultRules,
    );
    const direct = evaluateAvailability([appearance], asOf, defaultRules);
    expect(asOf.gamePk).toBe(2002);
    expect(fromBoard[0]?.state).toBe(direct.state);
    expect(fromBoard[0]?.reasons).toEqual(direct.reasons);
    expect(direct.state).toBe("Down");
    expect(direct.reasons).toContain("pitched earlier today");
  });
});
