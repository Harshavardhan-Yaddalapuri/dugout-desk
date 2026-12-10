import {
  type AsOf,
  type AvailabilityState,
  type Confidence,
  countsBefore,
  type EngineAppearance,
  evaluateAvailability,
  isShortRestStart,
  type SameDayOrder,
  sampleConfidence,
} from "./availability.js";
import { type PitcherConstraint, withConstraints } from "./constraint.js";
import type { Rules } from "./defaults.js";

export const BOARD_FIELDS = [
  "Pitcher",
  "State",
  "Rest",
  "Last",
  "Pitches 3d",
  "Pitches 7d",
  "Batters 3d",
  "Batters 7d",
  "Reason",
  "Confidence",
  "Stuff",
] as const;

export type BoardRole = "reliever" | "starter";

export type BoardPitcher = {
  personId: number;
  name: string;
  role?: BoardRole;
  onActiveRoster: boolean;
  seasonAppearances: number;
  lastStartDate?: string | null;
  appearances: EngineAppearance[];
};

export type BoardRow = {
  personId: number;
  name: string;
  state: AvailabilityState;
  daysRest: number | null;
  lastAppearance: string | null;
  pitches3d: number | null;
  pitches7d: number | null;
  battersFaced3d: number | null;
  battersFaced7d: number | null;
  backToBack: boolean;
  reasons: string[];
  confidence: Confidence;
  completeness: "complete" | "partial";
  appearanceIds: {
    daysRest: number[];
    pitches3d: number[];
    pitches7d: number[];
    battersFaced3d: number[];
    battersFaced7d: number[];
  };
};

export type BoardMetric =
  | "daysRest"
  | "pitches3d"
  | "pitches7d"
  | "battersFaced3d"
  | "battersFaced7d";

export function reportableLabel(row: BoardRow, metric: BoardMetric): string | null {
  if (metric === "daysRest") {
    return row.daysRest === null ? null : String(row.daysRest);
  }
  const count = row.appearanceIds[metric].length;
  if (count === 0) {
    return null;
  }
  const value = row[metric];
  return value === null ? "incomplete" : String(value);
}

const STATE_RANK: Record<AvailabilityState, number> = {
  Available: 0,
  Limited: 1,
  Down: 2,
};

export function boardRows(
  pitchers: readonly BoardPitcher[],
  asOf: AsOf,
  rules: Rules,
  options?: { sameDayOrder?: SameDayOrder; constraints?: readonly PitcherConstraint[] },
): BoardRow[] {
  const sameDayOrder = options?.sameDayOrder ?? "conservative";
  const constraints = options?.constraints ?? [];
  const rows = pitchers
    .filter((pitcher) => listed(pitcher, asOf, rules, sameDayOrder))
    .map((pitcher) => {
      const appearances = appearancesFor(pitcher.appearances, asOf, sameDayOrder);
      const availability = withConstraints(
        evaluateAvailability(appearances, asOf, rules, { sameDayOrder }),
        constraints.filter((row) => row.personId === pitcher.personId),
        appearances,
        asOf,
      );
      return {
        personId: pitcher.personId,
        name: pitcher.name,
        state: availability.state,
        daysRest: availability.daysRest,
        lastAppearance: availability.lastAppearance,
        pitches3d: availability.pitches3d,
        pitches7d: availability.pitches7d,
        battersFaced3d: availability.battersFaced3d,
        battersFaced7d: availability.battersFaced7d,
        backToBack: availability.backToBack,
        reasons: availability.reasons,
        confidence: sampleConfidence(pitcher.seasonAppearances, rules),
        completeness: availability.completeness,
        appearanceIds: availability.appearanceIds,
      };
    });
  return rows.sort((left, right) => {
    const byState = STATE_RANK[left.state] - STATE_RANK[right.state];
    if (byState !== 0) {
      return byState;
    }
    const byRest = restKey(right.daysRest) - restKey(left.daysRest);
    if (byRest !== 0) {
      return byRest;
    }
    const byPitches = pitchKey(left.pitches7d) - pitchKey(right.pitches7d);
    if (byPitches !== 0) {
      return byPitches;
    }
    return left.personId - right.personId;
  });
}

function appearancesFor(
  appearances: readonly EngineAppearance[],
  asOf: AsOf,
  sameDayOrder: SameDayOrder,
): EngineAppearance[] {
  if (sameDayOrder === "strict") {
    return appearances.filter((row) => countsBefore(row, asOf, "strict"));
  }
  return appearances.filter((row) => row.date <= asOf.date);
}

function listed(
  pitcher: BoardPitcher,
  asOf: AsOf,
  rules: Rules,
  sameDayOrder: SameDayOrder,
): boolean {
  if (!pitcher.onActiveRoster) {
    return false;
  }
  const lastStart = lastStartDate(appearancesFor(pitcher.appearances, asOf, sameDayOrder));
  if (lastStart === null) {
    return true;
  }
  return isShortRestStart(lastStart, asOf.date, rules);
}

function lastStartDate(appearances: readonly EngineAppearance[]): string | null {
  let last: string | null = null;
  for (const row of appearances) {
    if (!row.isStarter) {
      continue;
    }
    if (last === null || row.date > last) {
      last = row.date;
    }
  }
  return last;
}

function restKey(days: number | null): number {
  return days === null ? Number.POSITIVE_INFINITY : days;
}

function pitchKey(pitches: number | null): number {
  return pitches === null ? Number.POSITIVE_INFINITY : pitches;
}
