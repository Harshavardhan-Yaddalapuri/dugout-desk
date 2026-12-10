import { SEASON_MAX, SEASON_MIN } from "../config.js";

export class SeasonWindowError extends Error {
  readonly date: string;

  constructor(date: string) {
    super(`date ${date} is outside ${SEASON_MIN}-${SEASON_MAX}`);
    this.name = "SeasonWindowError";
    this.date = date;
  }
}

export function isCalendarDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }
  const year = Number(value.slice(0, 4));
  const month = Number(value.slice(5, 7));
  const day = Number(value.slice(8, 10));
  const utc = new Date(Date.UTC(year, month - 1, day));
  return (
    utc.getUTCFullYear() === year && utc.getUTCMonth() === month - 1 && utc.getUTCDate() === day
  );
}

export function assertCalendarDate(value: string): void {
  if (!isCalendarDate(value)) {
    throw new SeasonWindowError(value);
  }
  const year = Number(value.slice(0, 4));
  if (year < SEASON_MIN || year > SEASON_MAX) {
    throw new SeasonWindowError(value);
  }
}

export function assertSeasonYear(year: number): void {
  if (!Number.isInteger(year) || year < SEASON_MIN || year > SEASON_MAX) {
    throw new SeasonWindowError(String(year));
  }
}

export function assertStatsUrl(url: string): void {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new SeasonWindowError(url);
  }
  for (const season of parsed.searchParams.getAll("season")) {
    if (!/^\d{4}$/.test(season)) {
      throw new SeasonWindowError(season);
    }
    assertSeasonYear(Number(season));
  }
  for (const date of parsed.searchParams.getAll("date")) {
    assertCalendarDate(date);
  }
}
