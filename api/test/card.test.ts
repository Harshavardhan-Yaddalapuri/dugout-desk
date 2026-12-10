import { describe, expect, it } from "vitest";
import { matchupGrid, recommend } from "../src/matchup/grid.js";
import { boardRows } from "../src/rules/board.js";
import { defaultRules } from "../src/rules/defaults.js";
import { resolveAsOf } from "../src/rules/header.js";
import { buildDeskCard } from "../src/seed/desk.js";

describe("card recommendation", () => {
  it("ranks available arms by the lowest mean and flags a small sample", () => {
    const card = buildDeskCard();
    const date = "2024-06-18";
    const game = card.games.find((row) => row.gamePk === 618);
    if (!game) {
      throw new Error("missing matchup game");
    }
    const asOf = resolveAsOf(date, 1, [
      {
        gamePk: game.gamePk,
        status: game.status,
        doubleheaderFlag: game.doubleheaderFlag,
        startTimeUtc: game.startTimeUtc,
        venueName: game.venueName,
        homeTeamId: game.homeTeamId,
        awayTeamId: game.awayTeamId,
        homeAbbrev: "HOM",
        awayAbbrev: "AWY",
        homeProbable: null,
        awayProbable: null,
      },
    ]);
    const pitchers = card.people
      .filter((person) =>
        card.rosterStints.some(
          (stint) =>
            stint.personId === person.id &&
            stint.teamId === 1 &&
            stint.rosterType === "active" &&
            stint.fromDate <= date &&
            (stint.toDate === null || stint.toDate >= date),
        ),
      )
      .map((person) => ({
        personId: person.id,
        name: person.fullName,
        onActiveRoster: true,
        seasonAppearances: card.appearances.filter((row) => row.personId === person.id).length,
        appearances: card.appearances
          .filter((row) => row.personId === person.id)
          .map((row) => {
            const played = card.games.find((item) => item.gamePk === row.gamePk);
            return {
              id: row.id,
              gamePk: row.gamePk,
              date: played?.officialDate ?? date,
              pitches: row.pitches,
              battersFaced: row.battersFaced,
              isStarter: row.isStarter,
              startTimeUtc: played?.startTimeUtc ?? null,
            };
          }),
      }));
    const rows = boardRows(pitchers, asOf, defaultRules);
    const relievers = rows
      .filter((row) => {
        const pitcher = pitchers.find((item) => item.personId === row.personId);
        return pitcher && !pitcher.appearances.some((item) => item.isStarter);
      })
      .map((row) => {
        const person = card.people.find((item) => item.id === row.personId);
        const throws = person?.throws === "L" || person?.throws === "R" ? person.throws : null;
        return { personId: row.personId, name: row.name, throws, state: row.state };
      });
    const opponents = card.rosterStints
      .filter((stint) => stint.teamId === 2 && stint.position !== "P")
      .map((stint) => ({
        personId: stint.personId,
        name: card.people.find((person) => person.id === stint.personId)?.fullName ?? "",
      }));
    const plates = card.plateAppearances.flatMap((row) => {
      const played = card.games.find((item) => item.gamePk === row.gamePk);
      if (!played) {
        return [];
      }
      return [
        {
          batterId: row.batterId,
          pitcherId: row.pitcherId,
          batSide: row.batSide,
          pitchHand: row.pitchHand,
          season: played.season,
          officialDate: played.officialDate,
          onBase: row.onBase,
          countsInObp: row.countsInObp,
        },
      ];
    });
    const grid = matchupGrid({ date, gamePk: 618, relievers, opponents, plates });
    const ranked = recommend(grid);
    expect(grid.hitters).toHaveLength(3);
    expect(ranked.map((row) => row.name)).toEqual(["Ace", "Bea", "Dee"]);
    for (const row of ranked) {
      const cells = grid.rows.find((item) => item.personId === row.personId)?.cells ?? [];
      const entered = cells.filter((cell) => cell.kind === "estimate").length;
      expect(cells.filter((cell) => cell.kind === "none")).toHaveLength(1);
      expect(entered).toBe(2);
      expect(row.reason).toContain(`against ${entered} hitters`);
      expect(row.reason).toContain("No data cells are left out");
      expect(row.reason).not.toContain("nine");
    }
    expect(ranked.map((row) => row.state)).not.toContain("Down");
    expect(ranked.find((row) => row.name === "Bea")?.state).toBe("Limited");
    expect(ranked.some((row) => row.lowConfidence)).toBe(true);
  });
});
