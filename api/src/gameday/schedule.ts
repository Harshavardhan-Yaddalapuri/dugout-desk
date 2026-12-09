import { readFileSync } from "node:fs";
import path from "node:path";
import { isRecord } from "../json.js";
import { defaultFixturesDir } from "../paths.js";
import type { HeaderGame } from "../rules/header.js";

export type GameDayFile = {
  clubId: number;
  clubAbbrev: string;
  dates: Record<string, HeaderGame[]>;
};

export function loadGameDay(dir = defaultFixturesDir()): GameDayFile {
  const filePath = path.join(dir, "gameday.json");
  const parsed: unknown = JSON.parse(readFileSync(filePath, "utf8"));
  if (
    !isRecord(parsed) ||
    typeof parsed.clubId !== "number" ||
    typeof parsed.clubAbbrev !== "string"
  ) {
    throw new Error("gameday.json is missing clubId or clubAbbrev");
  }
  if (!isRecord(parsed.dates)) {
    throw new Error("gameday.json dates must be an object");
  }
  const dates: Record<string, HeaderGame[]> = {};
  for (const [date, games] of Object.entries(parsed.dates)) {
    if (!Array.isArray(games)) {
      throw new Error(`gameday.json ${date} must be a list`);
    }
    dates[date] = games.map((game) => readGame(game));
  }
  return { clubId: parsed.clubId, clubAbbrev: parsed.clubAbbrev, dates };
}

function readGame(value: unknown): HeaderGame {
  if (!isRecord(value) || typeof value.gamePk !== "number") {
    throw new Error("gameday game is missing gamePk");
  }
  return {
    gamePk: value.gamePk,
    status: text(value.status) ?? "Scheduled",
    doubleheaderFlag: text(value.doubleheaderFlag) ?? "N",
    startTimeUtc: text(value.startTimeUtc),
    venueName: text(value.venueName),
    homeTeamId: numberField(value.homeTeamId),
    awayTeamId: numberField(value.awayTeamId),
    homeAbbrev: text(value.homeAbbrev) ?? "",
    awayAbbrev: text(value.awayAbbrev) ?? "",
    homeProbable: text(value.homeProbable),
    awayProbable: text(value.awayProbable),
  };
}

function text(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function numberField(value: unknown): number {
  if (typeof value !== "number") {
    throw new Error("gameday game is missing a team id");
  }
  return value;
}
