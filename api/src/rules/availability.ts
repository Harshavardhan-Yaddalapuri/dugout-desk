import type { Rules } from "./defaults.js";

export const RULE_IDS = {
  pitchedEarlierToday: "pitched-earlier-today",
  sameDayOrderUnknown: "same-day-order-unknown",
  downConsecutiveDays: "down-consecutive-days",
  downPitchesYesterday: "down-pitches-yesterday",
  downPitches3d: "down-pitches-3d",
  pitchedYesterday: "pitched-yesterday",
  yesterdayCountMissing: "yesterday-count-missing",
  limitedPitches7d: "limited-pitches-7d",
  sevenDayCountMissing: "seven-day-count-missing",
  threeDayCountMissing: "three-day-count-missing",
  limitedBatters3d: "limited-batters-3d",
  threeDayBattersMissing: "three-day-batters-missing",
} as const;

export type RuleId = (typeof RULE_IDS)[keyof typeof RULE_IDS];

export type AvailabilityState = "Available" | "Limited" | "Down";
export type Confidence = "low" | "medium" | "high";

export type EngineAppearance = {
  id: number;
  gamePk: number;
  date: string;
  pitches: number | null;
  battersFaced: number | null;
  isStarter: boolean;
  startTimeUtc?: string | null;
};

export type AsOf = {
  date: string;
  gamePk?: number;
  startTimeUtc?: string | null;
};

export type SameDayOrder = "conservative" | "strict";

export function reasonText(id: RuleId, rules: Rules): string {
  switch (id) {
    case RULE_IDS.pitchedEarlierToday:
      return "pitched earlier today";
    case RULE_IDS.sameDayOrderUnknown:
      return "pitched in another game today, start order unknown";
    case RULE_IDS.downConsecutiveDays:
      return `pitched in each of the previous ${rules.downConsecutiveDays} calendar days`;
    case RULE_IDS.downPitchesYesterday:
      return `${rules.downPitchesYesterday} or more pitches yesterday`;
    case RULE_IDS.downPitches3d:
      return `${rules.downPitches3d} or more pitches in the last 3 days`;
    case RULE_IDS.pitchedYesterday:
      return "pitched yesterday";
    case RULE_IDS.yesterdayCountMissing:
      return "yesterday pitch count missing";
    case RULE_IDS.limitedPitches7d:
      return `${rules.limitedPitches7d} or more pitches in the last 7 days`;
    case RULE_IDS.sevenDayCountMissing:
      return "7-day pitch count missing";
    case RULE_IDS.threeDayCountMissing:
      return "3-day pitch count missing";
    case RULE_IDS.limitedBatters3d:
      return `${rules.limitedBatters3d} or more batters faced in the last 3 days`;
    case RULE_IDS.threeDayBattersMissing:
      return "3-day batter count missing";
    default: {
      const never: never = id;
      return never;
    }
  }
}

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
  ruleIds: RuleId[];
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
  options?: { sameDayOrder?: SameDayOrder },
): Availability {
  const sameDayOrder = options?.sameDayOrder ?? "conservative";
  const prior = appearances.filter((row) => countsBefore(row, asOf, sameDayOrder));
  const today = prior.filter((row) => row.date === asOf.date);
  const yesterday = shiftDate(asOf.date, -1);
  const yesterdayRows = prior.filter((row) => row.date === yesterday);
  const window3 = prior.filter((row) => inWindow(row.date, asOf.date, 3));
  const window7 = prior.filter((row) => inWindow(row.date, asOf.date, 7));
  const pitchesYesterday = sumKnown(yesterdayRows, "pitches");
  const pitches3d = sumKnown(window3, "pitches");
  const pitches7d = sumKnown(window7, "pitches");
  const battersFaced3d = sumKnown(window3, "battersFaced");
  const battersFaced7d = sumKnown(window7, "battersFaced");
  const backToBack = pitchedEachPreviousDay(prior, asOf.date, rules.downConsecutiveDays);
  const reasons: string[] = [];
  const ruleIds: RuleId[] = [];
  const addReason = (id: RuleId) => {
    ruleIds.push(id);
    reasons.push(reasonText(id, rules));
  };
  const earlierToday = today.filter((row) => startedEarlier(row, asOf));
  if (earlierToday.length > 0) {
    addReason(RULE_IDS.pitchedEarlierToday);
  }
  if (today.length > earlierToday.length) {
    addReason(RULE_IDS.sameDayOrderUnknown);
  }
  if (backToBack) {
    addReason(RULE_IDS.downConsecutiveDays);
  }
  if (pitchesYesterday.known >= rules.downPitchesYesterday) {
    addReason(RULE_IDS.downPitchesYesterday);
  }
  if (pitches3d.known >= rules.downPitches3d) {
    addReason(RULE_IDS.downPitches3d);
  }
  const down = reasons.length > 0;
  if (
    yesterdayRows.length > 0 &&
    pitchesYesterday.missing &&
    pitchesYesterday.known < rules.downPitchesYesterday
  ) {
    addReason(RULE_IDS.yesterdayCountMissing);
  } else if (
    !down &&
    yesterdayRows.length > 0 &&
    !pitchesYesterday.missing &&
    pitchesYesterday.known < rules.downPitchesYesterday
  ) {
    addReason(RULE_IDS.pitchedYesterday);
  }
  if (pitches7d.known >= rules.limitedPitches7d) {
    if (!down) {
      addReason(RULE_IDS.limitedPitches7d);
    }
  } else if (pitches7d.missing) {
    addReason(RULE_IDS.sevenDayCountMissing);
  }
  if (pitches3d.missing && pitches3d.known < rules.downPitches3d) {
    addReason(RULE_IDS.threeDayCountMissing);
  }
  if (battersFaced3d.known >= rules.limitedBatters3d) {
    if (!down) {
      addReason(RULE_IDS.limitedBatters3d);
    }
  } else if (battersFaced3d.missing) {
    addReason(RULE_IDS.threeDayBattersMissing);
  }
  const lastAppearance = latestDate(prior);
  const counted = prior.filter((row) => row.date === asOf.date || inWindow(row.date, asOf.date, 7));
  const completeness = counted.some(
    (row) => usableCount(row.pitches) === null || usableCount(row.battersFaced) === null,
  )
    ? "partial"
    : "complete";
  return {
    state: down ? "Down" : reasons.length > 0 ? "Limited" : "Available",
    daysRest: daysOfRest(lastAppearance, asOf.date),
    lastAppearance,
    pitches3d: publish(pitches3d, rules.downPitches3d),
    pitches7d: publish(pitches7d, rules.limitedPitches7d),
    battersFaced3d: publish(battersFaced3d, rules.limitedBatters3d),
    battersFaced7d: publish(battersFaced7d, null),
    backToBack,
    reasons,
    ruleIds,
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

type KnownSum = { known: number; missing: boolean };

export function countsBefore(
  row: EngineAppearance,
  asOf: AsOf,
  sameDayOrder: SameDayOrder,
): boolean {
  if (asOf.gamePk !== undefined && row.gamePk === asOf.gamePk) {
    return false;
  }
  if (row.date > asOf.date) {
    return false;
  }
  if (row.date < asOf.date) {
    return true;
  }
  if (sameDayOrder === "strict") {
    return Boolean(asOf.startTimeUtc && row.startTimeUtc && row.startTimeUtc < asOf.startTimeUtc);
  }
  if (asOf.startTimeUtc && row.startTimeUtc && row.startTimeUtc > asOf.startTimeUtc) {
    return false;
  }
  return true;
}

function startedEarlier(row: EngineAppearance, asOf: AsOf): boolean {
  return Boolean(asOf.startTimeUtc && row.startTimeUtc && row.startTimeUtc < asOf.startTimeUtc);
}

function usableCount(value: number | null): number | null {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0) {
    return null;
  }
  return value;
}

function sumKnown(rows: readonly EngineAppearance[], field: "pitches" | "battersFaced"): KnownSum {
  let known = 0;
  let missing = false;
  for (const row of rows) {
    const value = usableCount(row[field]);
    if (value === null) {
      missing = true;
      continue;
    }
    known += value;
  }
  return { known, missing };
}

function publish(sum: KnownSum, threshold: number | null): number | null {
  if (!sum.missing) {
    return sum.known;
  }
  if (threshold !== null && sum.known >= threshold) {
    return sum.known;
  }
  return null;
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
