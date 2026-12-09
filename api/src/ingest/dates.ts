import { assertCalendarDate, SeasonWindowError } from "../mlb/window.js";

export function dayBefore(isoDate: string): string {
  return shiftDate(isoDate, -1);
}

export function dayAfter(isoDate: string): string {
  return shiftDate(isoDate, 1);
}

export function eachDate(from: string, to: string): string[] {
  assertCalendarDate(from);
  assertCalendarDate(to);
  if (from > to) {
    throw new SeasonWindowError(from);
  }
  const dates: string[] = [];
  let cursor = from;
  while (cursor <= to) {
    dates.push(cursor);
    cursor = dayAfter(cursor);
  }
  return dates;
}

function shiftDate(isoDate: string, days: number): string {
  const year = Number(isoDate.slice(0, 4));
  const month = Number(isoDate.slice(5, 7));
  const day = Number(isoDate.slice(8, 10));
  const utc = new Date(Date.UTC(year, month - 1, day));
  utc.setUTCDate(utc.getUTCDate() + days);
  return utc.toISOString().slice(0, 10);
}
