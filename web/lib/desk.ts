import { CLUB_TEAM_ID, SEASON_MIN } from "@dugout-desk/api/config";
import { createRepository } from "@dugout-desk/api/repository";
import {
  activeRosterDelta,
  type BoardPitcher,
  type BoardRow,
  boardRows,
  type ChangeRow,
  defaultRules,
  diffBoards,
  type HeaderGame,
  previousClubDate,
  resolveAsOf,
  stuffLine,
} from "@dugout-desk/api/rules";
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

export async function loadConstraints(date: string) {
  const repo = createRepository();
  return repo.listConstraints(date);
}

export async function loadStuffLines(
  date: string,
  pitchers: readonly BoardPitcher[],
): Promise<Record<number, string>> {
  const repo = createRepository();
  const season = Number(date.slice(0, 4));
  const lines: Record<number, string> = {};
  for (const pitcher of pitchers) {
    const outings = [];
    for (const appearance of pitcher.appearances) {
      if (appearance.date >= date) {
        continue;
      }
      const pitches = await repo.listPitches(appearance.id);
      outings.push({
        date: appearance.date,
        season: Number(appearance.date.slice(0, 4)),
        pitches: pitches
          .filter((pitch) => pitch.isPitch)
          .map((pitch) => ({
            pitchType: pitch.pitchType,
            velocity: pitch.velocity === null ? null : Number(pitch.velocity),
            isPitch: true,
          })),
      });
    }
    lines[pitcher.personId] = stuffLine(outings, { date, season });
  }
  return lines;
}

export async function loadWhatChanged(
  today: string,
  todayRows: readonly BoardRow[],
): Promise<{ previousDate: string | null; rows: ChangeRow[] }> {
  const repo = createRepository();
  const games = await repo.listTeamGames(CLUB_TEAM_ID, `${SEASON_MIN}-01-01`, today);
  const previousDate = previousClubDate(games, CLUB_TEAM_ID, today);
  if (previousDate === null) {
    return { previousDate: null, rows: [] };
  }
  const [pitchers, header, todayStints, previousStints] = await Promise.all([
    loadClubPitchers(repo, CLUB_TEAM_ID, previousDate),
    loadHeaderGames(previousDate),
    repo.listRosterStints(CLUB_TEAM_ID, today),
    repo.listRosterStints(CLUB_TEAM_ID, previousDate),
  ]);
  const constraints = await repo.listConstraints(previousDate);
  const previousRows = boardRows(
    pitchers,
    resolveAsOf(previousDate, CLUB_TEAM_ID, header),
    defaultRules,
    { constraints },
  );
  const names = new Map<number, string>();
  for (const stint of [...todayStints, ...previousStints]) {
    if (names.has(stint.personId)) {
      continue;
    }
    const person = await repo.getPerson(stint.personId);
    names.set(stint.personId, person?.fullName ?? `Person ${stint.personId}`);
  }
  const delta = activeRosterDelta(previousStints, todayStints, names);
  return {
    previousDate,
    rows: diffBoards({
      today: todayRows,
      previous: previousRows,
      added: delta.added,
      removed: delta.removed,
    }),
  };
}
