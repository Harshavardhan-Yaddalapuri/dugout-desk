import { describe, expect, it } from "vitest";
import { gameDayHeader, type HeaderGame } from "../src/rules/header.js";

const CLUB = 1;

function game(partial: Partial<HeaderGame> & Pick<HeaderGame, "gamePk">): HeaderGame {
  return {
    status: "Scheduled",
    doubleheaderFlag: "N",
    startTimeUtc: "2024-07-03T23:10:00.000Z",
    venueName: "Home Park",
    homeTeamId: 1,
    awayTeamId: 2,
    homeAbbrev: "HOM",
    awayAbbrev: "AWY",
    homeProbable: "Home Starter",
    awayProbable: "Away Starter",
    ...partial,
  };
}

describe("game day header", () => {
  it("says there is no game when the club is not on the card", () => {
    expect(gameDayHeader(CLUB, []).kind).toBe("no-game");
    expect(gameDayHeader(CLUB, [game({ gamePk: 1, homeTeamId: 8, awayTeamId: 9 })]).kind).toBe(
      "no-game",
    );
  });

  it("lists both gamePks for a doubleheader", () => {
    const view = gameDayHeader(CLUB, [
      game({ gamePk: 8102, doubleheaderFlag: "Y", startTimeUtc: "2024-07-02T21:00:00.000Z" }),
      game({ gamePk: 8101, doubleheaderFlag: "Y", startTimeUtc: "2024-07-02T17:00:00.000Z" }),
    ]);
    expect(view.kind).toBe("doubleheader");
    if (view.kind !== "doubleheader") {
      return;
    }
    expect(view.games.map((row) => row.gamePk)).toEqual([8101, 8102]);
  });

  it("marks a missing probable as TBD and still names the park", () => {
    const view = gameDayHeader(CLUB, [game({ gamePk: 8201, homeProbable: null })]);
    expect(view.kind).toBe("tbd");
    if (view.kind !== "tbd") {
      return;
    }
    expect(view.game.venueName).toBe("Home Park");
    expect(view.game.awayAbbrev).toBe("AWY");
  });

  it("treats a fully postponed doubleheader as postponed, and keeps one postponed leg visible", () => {
    const both = gameDayHeader(CLUB, [
      game({
        gamePk: 2,
        doubleheaderFlag: "Y",
        status: "Postponed",
        startTimeUtc: "2024-07-02T23:00:00.000Z",
      }),
      game({
        gamePk: 1,
        doubleheaderFlag: "Y",
        status: "Postponed",
        startTimeUtc: "2024-07-02T17:00:00.000Z",
      }),
    ]);
    expect(both.kind).toBe("postponed");
    if (both.kind === "postponed") {
      expect(both.games.map((leg) => leg.gamePk)).toEqual([1, 2]);
    }
    const mixed = gameDayHeader(CLUB, [
      game({
        gamePk: 1,
        doubleheaderFlag: "Y",
        status: "Scheduled",
        startTimeUtc: "2024-07-02T23:00:00.000Z",
      }),
      game({
        gamePk: 2,
        doubleheaderFlag: "Y",
        status: "Postponed",
        startTimeUtc: "2024-07-02T17:00:00.000Z",
      }),
    ]);
    expect(mixed.kind).toBe("doubleheader");
    if (mixed.kind !== "doubleheader") {
      return;
    }
    expect(mixed.games.map((row) => row.gamePk)).toEqual([2, 1]);
    expect(mixed.games[0]?.status).toBe("Postponed");
  });

  it("marks a postponed game", () => {
    const view = gameDayHeader(CLUB, [game({ gamePk: 8301, status: "Postponed" })]);
    expect(view.kind).toBe("postponed");
  });

  it("shows opponent, park, first pitch, and both probables for a normal game", () => {
    const view = gameDayHeader(CLUB, [game({ gamePk: 8401 })]);
    expect(view.kind).toBe("scheduled");
    if (view.kind !== "scheduled") {
      return;
    }
    expect(view.opponent).toBe("AWY");
    expect(view.game.venueName).toBe("Home Park");
    expect(view.game.homeProbable).toBe("Home Starter");
    expect(view.game.awayProbable).toBe("Away Starter");
    expect(view.firstPitch).toBe("7:10 PM ET");
  });
});
