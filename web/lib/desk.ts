import { CLUB_TEAM_ID } from "@dugout-desk/api/config";
import { createRepository } from "@dugout-desk/api/repository";
import type { BoardPitcher, HeaderGame } from "@dugout-desk/api/rules";
import { loadClubPitchers } from "@dugout-desk/api/scorecard";

export async function loadHeaderGames(date: string): Promise<HeaderGame[]> {
  const repo = createRepository();
  const [games, teams] = await Promise.all([repo.listGamesByDate(date), repo.listTeams()]);
  const abbrev = new Map(teams.map((team) => [team.id, team.abbreviation]));
  const names = new Map<number, string>();
  for (const game of games) {
    for (const id of [game.homeProbableId, game.awayProbableId]) {
      if (id === null || names.has(id)) {
        continue;
      }
      const person = await repo.getPerson(id);
      if (person) {
        names.set(id, person.fullName);
      }
    }
  }
  return games
    .filter((game) => game.homeTeamId === CLUB_TEAM_ID || game.awayTeamId === CLUB_TEAM_ID)
    .map((game) => ({
      gamePk: game.gamePk,
      status: game.status,
      doubleheaderFlag: game.doubleheaderFlag,
      startTimeUtc: game.startTimeUtc,
      venueName: game.venueName,
      homeTeamId: game.homeTeamId,
      awayTeamId: game.awayTeamId,
      homeAbbrev: abbrev.get(game.homeTeamId) ?? "",
      awayAbbrev: abbrev.get(game.awayTeamId) ?? "",
      homeProbable: game.homeProbableId === null ? null : (names.get(game.homeProbableId) ?? null),
      awayProbable: game.awayProbableId === null ? null : (names.get(game.awayProbableId) ?? null),
    }));
}

export async function loadBoardPitchers(asOf: string): Promise<{
  pitchers: BoardPitcher[];
  stamp: { label: string; finishedAt: string } | null;
}> {
  const repo = createRepository();
  const pitchers = await loadClubPitchers(repo, CLUB_TEAM_ID, asOf);
  return { pitchers, stamp: await repo.latestIngest() };
}
