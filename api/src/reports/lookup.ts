import { CLUB_TEAM_ID } from "../config.js";
import type { StatsRepository } from "../repository/stats.js";
import { type BoardMetric, boardRows, reportableLabel } from "../rules/board.js";
import { defaultRules } from "../rules/defaults.js";
import type { HeaderGame } from "../rules/header.js";
import { resolveAsOf } from "../rules/header.js";
import { loadClubPitchers } from "../scorecard/score.js";

const METRIC = /^(daysRest|pitches3d|pitches7d|battersFaced3d|battersFaced7d)$/;

export async function lookupCell(repo: StatsRepository, cellPath: string): Promise<string | null> {
  const [date, personText, metricText] = cellPath.split("/");
  if (!date || !personText || !metricText || !METRIC.test(metricText)) {
    return null;
  }
  const personId = Number(personText);
  const metric = metricText as BoardMetric;
  const pitchers = await loadClubPitchers(repo, CLUB_TEAM_ID, date);
  const games = await repo.listGamesByDate(date);
  const header: HeaderGame[] = games
    .filter((game) => game.homeTeamId === CLUB_TEAM_ID || game.awayTeamId === CLUB_TEAM_ID)
    .map((game) => ({
      gamePk: game.gamePk,
      status: game.status,
      doubleheaderFlag: game.doubleheaderFlag,
      startTimeUtc: game.startTimeUtc,
      venueName: game.venueName,
      homeTeamId: game.homeTeamId,
      awayTeamId: game.awayTeamId,
      homeAbbrev: "",
      awayAbbrev: "",
      homeProbable: null,
      awayProbable: null,
    }));
  const rows = boardRows(pitchers, resolveAsOf(date, CLUB_TEAM_ID, header), defaultRules);
  const row = rows.find((item) => item.personId === personId);
  if (!row) {
    return null;
  }
  return reportableLabel(row, metric);
}
