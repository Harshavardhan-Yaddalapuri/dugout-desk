import type { Rules } from "./defaults.js";

export type AvailabilityState = "Available" | "Limited" | "Down";
export type Confidence = "low" | "medium" | "high";

export type EngineAppearance = {
  id: number;
  gamePk: number;
  date: string;
  pitches: number | null;
  battersFaced: number | null;
  isStarter: boolean;
};

export type AsOf = {
  date: string;
  gamePk?: number;
};

export type Availability = {
  state: AvailabilityState;
  daysRest: number | null;
  lastAppearance: string | null;
  pitches3d: number | null;
  pitches7d: number | null;
  battersFaced3d: number | null;
  battersFaced7d: number | null;
  backToBack: boolean;
  reasons: string[];
  appearanceIds: {
    daysRest: number[];
    pitches3d: number[];
    pitches7d: number[];
    battersFaced3d: number[];
    battersFaced7d: number[];
  };
  completeness: "complete" | "partial";
};

const DAY_MS = 86_400_000;

export function venueLocalDate(instantUtc: string, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date(instantUtc));
  const year = parts.find((part) => part.type === "year")?.value;
  const month = parts.find((part) => part.type === "month")?.value;
  const day = parts.find((part) => part.type === "day")?.value;
  if (!year || !month || !day) {
    throw new Error(`cannot resolve ${instantUtc} in ${timeZone}`);
  }
  return `${year}-${month}-${day}`;
}

export function restDate(input: {
  startUtc: string;
  endUtc: string;
  timeZone: string;
  resumedOn?: string;
}): string {
  if (input.resumedOn) {
    return input.resumedOn;
  }
  return venueLocalDate(input.startUtc, input.timeZone);
}

export function calendarDaysBetween(earlier: string, later: string): number {
  const start = Date.parse(`${earlier}T00:00:00Z`);
  const end = Date.parse(`${later}T00:00:00Z`);
  return Math.round((end - start) / DAY_MS);
}

export function isShortRestStart(lastStartDate: string, asOfDate: string, rules: Rules): boolean {
  const gap = calendarDaysBetween(lastStartDate, asOfDate);
  return gap >= 0 && gap <= rules.shortRestDays;
}

export function sampleConfidence(appearancesThisSeason: number, rules: Rules): Confidence {
  if (appearancesThisSeason < rules.confidenceLowBelow) {
    return "low";
  }
  if (appearancesThisSeason < rules.confidenceHighAt) {
    return "medium";
  }
  return "high";
}

export function evaluateAvailability(
  appearances: readonly EngineAppearance[],
  asOf: AsOf,
  rules: Rules,
): Availability {
  const prior = appearances.filter((row) => {
    if (asOf.gamePk !== undefined && row.gamePk === asOf.gamePk) {
      return false;
    }
    return row.date <= asOf.date;
  });
  const today = prior.filter((row) => row.date === asOf.date);
  const yesterday = shiftDate(asOf.date, -1);
  const yesterdayRows = prior.filter((row) => row.date === yesterday);
  const window3 = prior.filter((row) => inWindow(row.date, asOf.date, 3));
  const window7 = prior.filter((row) => inWindow(row.date, asOf.date, 7));
  const pitchesYesterday = sum(yesterdayRows, "pitches");
  const pitches3d = sum(window3, "pitches");
  const pitches7d = sum(window7, "pitches");
  const battersFaced3d = sum(window3, "battersFaced");
  const battersFaced7d = sum(window7, "battersFaced");
  const backToBack = pitchedEachPreviousDay(prior, asOf.date, rules.downConsecutiveDays);
  const reasons: string[] = [];
  if (today.length > 0) {
    reasons.push("pitched earlier today");
  }
  if (backToBack) {
    reasons.push(`pitched in each of the previous ${rules.downConsecutiveDays} calendar days`);
  }
  if (pitchesYesterday !== null && pitchesYesterday >= rules.downPitchesYesterday) {
    reasons.push(`${rules.downPitchesYesterday} or more pitches yesterday`);
  }
  if (pitches3d !== null && pitches3d >= rules.downPitches3d) {
    reasons.push(`${rules.downPitches3d} or more pitches in the last 3 days`);
  }
  const down = reasons.length > 0;
  if (!down) {
    if (yesterdayRows.length > 0 && pitchesYesterday === null) {
      reasons.push("pitched yesterday, pitch count missing");
    } else if (
      yesterdayRows.length > 0 &&
      pitchesYesterday !== null &&
      pitchesYesterday < rules.downPitchesYesterday
    ) {
      reasons.push("pitched yesterday");
    }
    if (pitches7d !== null && pitches7d >= rules.limitedPitches7d) {
      reasons.push(`${rules.limitedPitches7d} or more pitches in the last 7 days`);
    }
    if (battersFaced3d !== null && battersFaced3d >= rules.limitedBatters3d) {
      reasons.push(`${rules.limitedBatters3d} or more batters faced in the last 3 days`);
    }
  }
  const lastAppearance = latestDate(prior);
  const counted = prior.filter((row) => row.date === asOf.date || inWindow(row.date, asOf.date, 7));
  const completeness = counted.some((row) => row.pitches === null || row.battersFaced === null)
    ? "partial"
    : "complete";
  return {
    state: down ? "Down" : reasons.length > 0 ? "Limited" : "Available",
    daysRest: daysOfRest(lastAppearance, asOf.date),
    lastAppearance,
    pitches3d,
    pitches7d,
    battersFaced3d,
    battersFaced7d,
    backToBack,
    reasons,
    appearanceIds: {
      daysRest: idsOn(prior, lastAppearance),
      pitches3d: ids(window3),
      pitches7d: ids(window7),
      battersFaced3d: ids(window3),
      battersFaced7d: ids(window7),
    },
    completeness,
  };
}

function daysOfRest(last: string | null, asOf: string): number | null {
  if (last === null) {
    return null;
  }
  return Math.max(0, calendarDaysBetween(last, asOf) - 1);
}

function inWindow(date: string, asOf: string, days: number): boolean {
  const gap = calendarDaysBetween(date, asOf);
  return gap >= 1 && gap <= days;
}

function pitchedEachPreviousDay(
  rows: readonly EngineAppearance[],
  asOf: string,
  days: number,
): boolean {
  for (let offset = 1; offset <= days; offset += 1) {
    const date = shiftDate(asOf, -offset);
    if (!rows.some((row) => row.date === date)) {
      return false;
    }
  }
  return days > 0;
}

function sum(rows: readonly EngineAppearance[], field: "pitches" | "battersFaced"): number | null {
  let total = 0;
  for (const row of rows) {
    const value = row[field];
    if (value === null) {
      return null;
    }
    total += value;
  }
  return total;
}

function latestDate(rows: readonly EngineAppearance[]): string | null {
  let latest: string | null = null;
  for (const row of rows) {
    if (latest === null || row.date > latest) {
      latest = row.date;
    }
  }
  return latest;
}

function ids(rows: readonly EngineAppearance[]): number[] {
  return rows.map((row) => row.id).sort((left, right) => left - right);
}

function idsOn(rows: readonly EngineAppearance[], date: string | null): number[] {
  if (date === null) {
    return [];
  }
  return ids(rows.filter((row) => row.date === date));
}

function shiftDate(iso: string, delta: number): string {
  const utc = new Date(`${iso}T00:00:00Z`);
  utc.setUTCDate(utc.getUTCDate() + delta);
  return utc.toISOString().slice(0, 10);
}
