import type { PaConfidence } from "../matchup/grid.js";
import type { AvailabilityState } from "../rules/availability.js";
import { projectUsage, type UsageState } from "../rules/usage.js";

export type LiveArm = {
  personId: number;
  name: string;
  state: AvailabilityState;
  estimate: number | null;
  pa: number;
  confidence: PaConfidence;
};

export function rankLive(arms: readonly LiveArm[], burned: readonly number[]): LiveArm[] {
  const gone = new Set(burned);
  return arms
    .filter((arm) => arm.state !== "Down" && !gone.has(arm.personId))
    .slice()
    .sort((left, right) => {
      if (left.estimate === null && right.estimate === null) {
        return left.personId - right.personId;
      }
      if (left.estimate === null) {
        return 1;
      }
      if (right.estimate === null) {
        return -1;
      }
      return left.estimate - right.estimate || left.personId - right.personId;
    });
}

export function realOutingPitches(
  rows: readonly { pitches: number | null; confidencePadding?: boolean; date?: string }[],
  beforeDate?: string,
): number[] {
  return rows.flatMap((row) => {
    if (beforeDate !== undefined && (row.date === undefined || row.date >= beforeDate)) {
      return [];
    }
    if (row.confidencePadding) {
      return [];
    }
    if (row.pitches === null || !Number.isInteger(row.pitches) || row.pitches <= 0) {
      return [];
    }
    return [row.pitches];
  });
}

export function medianPitches(counts: readonly number[]): number | null {
  if (counts.length === 0) {
    return null;
  }
  const sorted = [...counts].sort((left, right) => left - right);
  const mid = Math.floor(sorted.length / 2);
  const high = sorted[mid];
  const low = sorted[sorted.length - 1 - mid];
  if (high === undefined || low === undefined) {
    return null;
  }
  return (low + high) / 2;
}

export const DEFAULT_LIVE_PITCHES = 20;

export function cannotReturnTomorrow(
  state: UsageState,
  personId: number,
  date: string,
  outingPitches: readonly number[],
): boolean {
  const median = medianPitches(outingPitches);
  const pitches = median === null ? DEFAULT_LIVE_PITCHES : Math.ceil(median);
  const days = projectUsage(state, { personId, pitches, date }, 1);
  return days[0]?.arm.after === "Down";
}
