export type BattedSide = "L" | "R";

export type StoredPlateAppearance = {
  gamePk: number;
  atBatIndex: number;
  batterId: number;
  pitcherId: number;
  batSide: BattedSide;
  pitchHand: BattedSide;
  eventType: string;
  onBase: boolean;
  countsInObp: boolean;
};

export type PaClass = {
  onBase: boolean;
  countsInObp: boolean;
};

export type SplitRole = "hitter" | "pitcher";

export type SplitSeason = number | "window";

export type SplitLine = {
  personId: number;
  role: SplitRole;
  versus: BattedSide;
  season: SplitSeason;
  pa: number;
  onBase: number;
};

export type SplitQuery = {
  personIds: readonly number[];
  role: SplitRole;
  beforeDate?: string;
};

export type DatedSplitInput = {
  batterId: number;
  pitcherId: number;
  batSide: BattedSide;
  pitchHand: BattedSide;
  season: number;
  officialDate: string;
  onBase: boolean;
  countsInObp: boolean;
};

const ON_BASE = new Set([
  "single",
  "double",
  "triple",
  "home_run",
  "walk",
  "intent_walk",
  "hit_by_pitch",
]);

const COUNTS_OUT = new Set([
  "strikeout",
  "strikeout_double_play",
  "field_out",
  "force_out",
  "field_error",
  "fielders_choice",
  "fielders_choice_out",
  "grounded_into_double_play",
  "double_play",
  "triple_play",
  "sac_fly",
  "sac_fly_double_play",
]);

const LEFT_OUT = new Set(["sac_bunt", "sac_bunt_double_play", "catcher_interf", "truncated_pa"]);

export function classifyEvent(eventType: string): PaClass | null {
  if (ON_BASE.has(eventType)) {
    return { onBase: true, countsInObp: true };
  }
  if (COUNTS_OUT.has(eventType)) {
    return { onBase: false, countsInObp: true };
  }
  if (LEFT_OUT.has(eventType)) {
    return { onBase: false, countsInObp: false };
  }
  return null;
}

export function listSplitLines(rows: readonly DatedSplitInput[], query: SplitQuery): SplitLine[] {
  if (query.personIds.length === 0) {
    return [];
  }
  const wanted = new Set(query.personIds);
  const buckets = new Map<string, { pa: number; onBase: number }>();
  for (const row of rows) {
    if (!row.countsInObp) {
      continue;
    }
    if (query.beforeDate !== undefined && row.officialDate >= query.beforeDate) {
      continue;
    }
    const subject = query.role === "hitter" ? row.batterId : row.pitcherId;
    if (!wanted.has(subject)) {
      continue;
    }
    const versus = query.role === "hitter" ? row.pitchHand : row.batSide;
    add(buckets, subject, query.role, versus, row.season, row.onBase);
    add(buckets, subject, query.role, versus, "window", row.onBase);
  }
  const lines: SplitLine[] = [];
  for (const [key, bucket] of buckets) {
    const [personId, role, versus, season] = key.split("|");
    lines.push({
      personId: Number(personId),
      role: role === "pitcher" ? "pitcher" : "hitter",
      versus: versus === "R" ? "R" : "L",
      season: season === "window" ? "window" : Number(season),
      pa: bucket.pa,
      onBase: bucket.onBase,
    });
  }
  lines.sort(bySplitLine);
  return lines;
}

function add(
  buckets: Map<string, { pa: number; onBase: number }>,
  personId: number,
  role: SplitRole,
  versus: BattedSide,
  season: SplitSeason,
  onBase: boolean,
): void {
  const key = `${personId}|${role}|${versus}|${season}`;
  const bucket = buckets.get(key) ?? { pa: 0, onBase: 0 };
  bucket.pa += 1;
  if (onBase) {
    bucket.onBase += 1;
  }
  buckets.set(key, bucket);
}

function bySplitLine(left: SplitLine, right: SplitLine): number {
  if (left.personId !== right.personId) {
    return left.personId - right.personId;
  }
  if (left.role !== right.role) {
    return left.role < right.role ? -1 : 1;
  }
  if (left.versus !== right.versus) {
    return left.versus < right.versus ? -1 : 1;
  }
  return seasonRank(left.season) - seasonRank(right.season);
}

function seasonRank(season: SplitSeason): number {
  return season === "window" ? 10000 : season;
}
