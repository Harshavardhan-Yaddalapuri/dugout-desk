import path from "node:path";
import { loadGameDay } from "@dugout-desk/api/gameday";
import { gameDayHeader } from "@dugout-desk/api/rules";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { GameHeader } from "../app/header";

const card = loadGameDay(path.join(process.cwd(), "..", "fixtures"));

function html(date: string): string {
  const view = gameDayHeader(card.clubId, card.dates[date] ?? []);
  return renderToStaticMarkup(<GameHeader view={view} />);
}

describe("four fixture dates", () => {
  it("renders no game, a doubleheader, a TBD starter, and a postponement", () => {
    expect(html("2024-07-01")).toContain("No game today");
    const twin = html("2024-07-02");
    expect(twin).toContain("Doubleheader");
    expect(twin).toContain("8101");
    expect(twin).toContain("8102");
    const tbd = html("2024-07-03");
    expect(tbd).toContain("Starter TBD");
    expect(tbd).toContain("Home Park");
    expect(tbd).toContain("AWY");
    expect(html("2024-07-04")).toContain("Postponed");
  });
});
