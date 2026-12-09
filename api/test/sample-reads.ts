import { expect } from "vitest";
import type { StatsRepository } from "../src/repository/stats.js";

export async function assertSampleReads(repo: StatsRepository): Promise<void> {
  const teams = await repo.listTeams();
  expect(teams.map((team) => team.abbreviation)).toEqual(["HOM", "AWY"]);

  expect(await repo.getGame(999)).toBeNull();
  const game = await repo.getGame(1001);
  expect(game?.officialDate).toBe("2024-06-30");
  expect(game?.doubleheaderFlag).toBe("Y");
  expect(game?.season).toBe(2024);

  const games = await repo.listGamesByDate("2024-06-30");
  expect(games.map((row) => row.gamePk)).toEqual([1001, 1002]);
  expect(await repo.listGamesByDate("2024-06-29")).toEqual([]);

  const appearances = await repo.listAppearances(1001);
  expect(appearances[0]).toMatchObject({
    pitches: 88,
    battersFaced: 22,
    innings: "5.0",
    isStarter: true,
  });

  const stints = await repo.listRosterStints(1, "2024-06-30");
  expect(stints.map((row) => row.personId)).toEqual([10]);
  expect(await repo.listRosterStints(1, "2024-03-01")).toEqual([]);

  const pitches = await repo.listPitches(1);
  expect(pitches[0]).toMatchObject({
    velocity: "95.4",
    pitchType: "FF",
    isPitch: true,
    spinRate: 2400,
  });

  const person = await repo.getPerson(10);
  expect(person).toMatchObject({ fullName: "Home Starter", throws: "L", bats: "L" });
}
