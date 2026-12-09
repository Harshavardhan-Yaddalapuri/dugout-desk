import { SEASON_MAX, SEASON_MIN } from "../config.js";
import type { MlbClient } from "./client.js";
import {
  boxscoreUrl,
  liveFeedUrl,
  readScheduleGames,
  rosterUrl,
  scheduleByDateUrl,
} from "./endpoints.js";

export class SeasonWindowError extends Error {
  readonly date: string;

  constructor(date: string) {
    super(`date ${date} is outside ${SEASON_MIN}-${SEASON_MAX}`);
    this.name = "SeasonWindowError";
    this.date = date;
  }
}

export function assertSeasonDate(date: string): void {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    throw new SeasonWindowError(date);
  }
  const year = Number(date.slice(0, 4));
  if (year < SEASON_MIN || year > SEASON_MAX) {
    throw new SeasonWindowError(date);
  }
}

export async function recordDate(date: string, client: MlbClient): Promise<string[]> {
  assertSeasonDate(date);
  const urls = [scheduleByDateUrl(date)];
  const schedule = await client.get(scheduleByDateUrl(date));
  const game = readScheduleGames(schedule.body)[0];
  if (!game) {
    return urls;
  }
  const more = [
    boxscoreUrl(game.gamePk),
    liveFeedUrl(game.gamePk),
    rosterUrl(game.homeTeamId, date, "active"),
  ];
  for (const url of more) {
    await client.get(url);
  }
  return [...urls, ...more];
}
