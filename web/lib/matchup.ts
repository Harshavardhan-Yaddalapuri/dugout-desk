import { CLUB_TEAM_ID } from "@dugout-desk/api/config";
import { type MatchupGrid, matchupGrid } from "@dugout-desk/api/matchup";
import { createRepository } from "@dugout-desk/api/repository";
import { boardRows, defaultRules, resolveAsOf } from "@dugout-desk/api/rules";
import { loadClubPitchers } from "@dugout-desk/api/scorecard";
import { loadHeaderGames } from "./desk";

export type LoadedMatchup = MatchupGrid & { generatedAt: string };

export async function loadMatchup(date: string, gamePk: number): Promise<LoadedMatchup | null> {
  const repo = createRepository();
  const game = await repo.getGame(gamePk);
  if (!game || game.officialDate !== date) {
    return null;
  }
  const clubHome = game.homeTeamId === CLUB_TEAM_ID;
  const opponentId = clubHome ? game.awayTeamId : game.homeTeamId;
  const starterId = clubHome ? game.homeProbableId : game.awayProbableId;
  const [loaded, header, stints, plates, stamp] = await Promise.all([
    loadClubPitchers(repo, CLUB_TEAM_ID, date),
    loadHeaderGames(date),
    repo.listRosterStints(opponentId, date),
    repo.listPlateAppearances(date),
    repo.latestIngest(),
  ]);
  const asOf = resolveAsOf(date, CLUB_TEAM_ID, header);
  const board = boardRows(loaded, asOf, defaultRules);
  const relievers = [];
  for (const row of board) {
    const pitcher = loaded.find((item) => item.personId === row.personId);
    if (!pitcher || pitcher.appearances.some((item) => item.isStarter)) {
      continue;
    }
    if (row.personId === starterId) {
      continue;
    }
    const person = await repo.getPerson(row.personId);
    const throws = person?.throws === "L" || person?.throws === "R" ? person.throws : null;
    relievers.push({
      personId: row.personId,
      name: row.name,
      throws,
      state: row.state,
    });
  }
  const opponents = [];
  for (const stint of stints) {
    if (stint.rosterType !== "active" || stint.position === "P") {
      continue;
    }
    const person = await repo.getPerson(stint.personId);
    if (!person) {
      continue;
    }
    opponents.push({ personId: person.id, name: person.fullName });
  }
  const grid = matchupGrid({ date, gamePk, relievers, opponents, plates });
  return { ...grid, generatedAt: stamp?.finishedAt ?? date };
}
