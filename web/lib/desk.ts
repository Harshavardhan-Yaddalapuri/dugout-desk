import { CLUB_TEAM_ID } from "@dugout-desk/api/config";
import { createRepository } from "@dugout-desk/api/repository";
import type { BoardPitcher, HeaderGame } from "@dugout-desk/api/rules";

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
  const stints = await repo.listRosterStints(CLUB_TEAM_ID, asOf);
  const personIds = [
    ...new Set(
      stints.filter((stint) => stint.rosterType === "active").map((stint) => stint.personId),
    ),
  ];
  const logs = await repo.listPersonAppearances(personIds, asOf);
  const year = Number(asOf.slice(0, 4));
  const pitchers: BoardPitcher[] = [];
  for (const personId of personIds) {
    const person = await repo.getPerson(personId);
    const appearances = logs.filter((row) => row.personId === personId);
    pitchers.push({
      personId,
      name: person?.fullName ?? `Person ${personId}`,
      onActiveRoster: true,
      seasonAppearances: appearances.filter((row) => row.season === year).length,
      appearances: appearances.map((row) => ({
        id: row.id,
        gamePk: row.gamePk,
        date: row.officialDate,
        pitches: row.pitches,
        battersFaced: row.battersFaced,
        isStarter: row.isStarter,
        startTimeUtc: row.startTimeUtc,
      })),
    });
  }
  return { pitchers, stamp: await repo.latestIngest() };
}
