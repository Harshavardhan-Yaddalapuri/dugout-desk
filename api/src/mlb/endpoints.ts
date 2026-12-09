import { isRecord } from "../json.js";
import { assertCalendarDate, assertSeasonYear } from "./window.js";

export const COPYRIGHT_URL = "https://gdx.mlb.com/components/copyright.txt";

export function scheduleByDateUrl(date: string): string {
  assertCalendarDate(date);
  return `https://statsapi.mlb.com/api/v1/schedule?sportId=1&date=${date}`;
}

export function scheduleSeasonUrl(season: number): string {
  assertSeasonYear(season);
  return `https://statsapi.mlb.com/api/v1/schedule?sportId=1&season=${season}&gameType=R`;
}

export function teamsSeasonUrl(season: number): string {
  assertSeasonYear(season);
  return `https://statsapi.mlb.com/api/v1/teams?sportId=1&season=${season}`;
}

export function boxscoreUrl(gamePk: number): string {
  return `https://statsapi.mlb.com/api/v1/game/${gamePk}/boxscore`;
}

export function liveFeedUrl(gamePk: number): string {
  return `https://statsapi.mlb.com/api/v1.1/game/${gamePk}/feed/live`;
}

export function rosterUrl(teamId: number, date: string, rosterType: "active" | "40Man"): string {
  assertCalendarDate(date);
  return `https://statsapi.mlb.com/api/v1/teams/${teamId}/roster?rosterType=${rosterType}&date=${date}`;
}

export function personUrl(personId: number): string {
  return `https://statsapi.mlb.com/api/v1/people/${personId}`;
}

export type ScheduleGameRef = {
  gamePk: number;
  officialDate: string;
  doubleHeader: string;
  gameNumber: number;
  homeTeamId: number;
  awayTeamId: number;
  homeAbbreviation: string | null;
  awayAbbreviation: string | null;
  homeName: string | null;
  awayName: string | null;
  status: string | null;
};

export function readScheduleGames(body: Uint8Array): ScheduleGameRef[] {
  const parsed: unknown = JSON.parse(new TextDecoder().decode(body));
  if (!isRecord(parsed) || !Array.isArray(parsed.dates)) {
    return [];
  }
  const games: ScheduleGameRef[] = [];
  for (const date of parsed.dates) {
    if (!isRecord(date) || !Array.isArray(date.games)) {
      continue;
    }
    for (const game of date.games) {
      const ref = readGame(game);
      if (ref) {
        games.push(ref);
      }
    }
  }
  return games;
}

function readGame(value: unknown): ScheduleGameRef | null {
  if (!isRecord(value) || typeof value.gamePk !== "number") {
    return null;
  }
  if (typeof value.officialDate !== "string" || typeof value.doubleHeader !== "string") {
    return null;
  }
  if (!isRecord(value.teams) || !isRecord(value.teams.home) || !isRecord(value.teams.away)) {
    return null;
  }
  const home = teamSide(value.teams.home);
  const away = teamSide(value.teams.away);
  if (!home || !away) {
    return null;
  }
  const status =
    isRecord(value.status) && typeof value.status.detailedState === "string"
      ? value.status.detailedState
      : null;
  return {
    gamePk: value.gamePk,
    officialDate: value.officialDate,
    doubleHeader: value.doubleHeader,
    gameNumber: typeof value.gameNumber === "number" ? value.gameNumber : 1,
    homeTeamId: home.id,
    awayTeamId: away.id,
    homeAbbreviation: home.abbreviation,
    awayAbbreviation: away.abbreviation,
    homeName: home.name,
    awayName: away.name,
    status,
  };
}

function teamSide(
  value: unknown,
): { id: number; abbreviation: string | null; name: string | null } | null {
  if (!isRecord(value) || !isRecord(value.team) || typeof value.team.id !== "number") {
    return null;
  }
  return {
    id: value.team.id,
    abbreviation: typeof value.team.abbreviation === "string" ? value.team.abbreviation : null,
    name: typeof value.team.name === "string" ? value.team.name : null,
  };
}
