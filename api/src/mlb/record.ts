import type { MlbClient } from "./client.js";
import {
  boxscoreUrl,
  liveFeedUrl,
  readScheduleGames,
  rosterUrl,
  scheduleByDateUrl,
} from "./endpoints.js";
import { assertCalendarDate, SeasonWindowError } from "./window.js";

export { SeasonWindowError };

export function assertSeasonDate(date: string): void {
  assertCalendarDate(date);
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
