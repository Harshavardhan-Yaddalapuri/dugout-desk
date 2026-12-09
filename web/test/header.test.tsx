import { gameDayHeader, type HeaderGame } from "@dugout-desk/api/rules";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { GameHeader } from "../app/header";

function game(partial: Partial<HeaderGame> & Pick<HeaderGame, "gamePk">): HeaderGame {
  return {
    status: "Scheduled",
    doubleheaderFlag: "Y",
    startTimeUtc: "2024-07-02T21:05:00.000Z",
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

describe("header rendering", () => {
  it("names an empty date and shows both doubleheader legs", () => {
    const empty = renderToStaticMarkup(
      <GameHeader view={{ kind: "no-game", date: "2024-07-01" }} />,
    );
    expect(empty).toContain("No games on 2024-07-01");
    const view = gameDayHeader(1, [
      game({ gamePk: 1, startTimeUtc: "2024-07-02T23:40:00.000Z" }),
      game({
        gamePk: 2,
        startTimeUtc: "2024-07-02T17:05:00.000Z",
        status: "Postponed",
        homeProbable: null,
      }),
    ]);
    const html = renderToStaticMarkup(<GameHeader view={view} />);
    expect(html.indexOf("gamePk 2")).toBeLessThan(html.indexOf("gamePk 1"));
    const postponedAt = html.indexOf("Postponed");
    const opponentAt = html.indexOf("vs AWY");
    const firstLegAt = html.indexOf("gamePk 2");
    expect(postponedAt).toBeGreaterThanOrEqual(0);
    expect(postponedAt).toBeLessThan(opponentAt);
    expect(opponentAt).toBeLessThan(firstLegAt);
    expect(html).toContain("TBD");
    expect(html).toContain("Home Park");
    expect(html).toContain("ET");
  });

  it("shows the known opposing starter when the club probable is TBD", () => {
    const view = gameDayHeader(1, [
      game({
        gamePk: 8201,
        doubleheaderFlag: "N",
        homeProbable: null,
        awayProbable: "Away Starter",
      }),
    ]);
    const html = renderToStaticMarkup(<GameHeader view={view} />);
    expect(html).toContain("Away Starter");
    expect(html).toContain("TBD");
    expect(html).not.toContain("Starter TBD");
    const scheduled = gameDayHeader(1, [
      game({
        gamePk: 8401,
        doubleheaderFlag: "N",
        homeProbable: "Home Starter",
        awayProbable: null,
      }),
    ]);
    const scheduledHtml = renderToStaticMarkup(<GameHeader view={scheduled} />);
    expect(scheduledHtml).toContain("Home Starter");
    expect(scheduledHtml).toContain("AWY TBD");
  });

  it("lists every postponed doubleheader leg and its gamePk", () => {
    const view = gameDayHeader(1, [
      game({
        gamePk: 2,
        status: "Postponed",
        startTimeUtc: "2024-07-02T23:00:00.000Z",
      }),
      game({
        gamePk: 1,
        status: "Cancelled",
        startTimeUtc: "2024-07-02T17:00:00.000Z",
      }),
    ]);
    const html = renderToStaticMarkup(<GameHeader view={view} />);
    expect(html).toContain("gamePk 1");
    expect(html).toContain("gamePk 2");
    expect(html).toContain("Cancelled");
    expect(html).toContain("Postponed");
  });
});
