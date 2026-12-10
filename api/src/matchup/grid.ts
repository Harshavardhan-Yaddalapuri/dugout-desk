import { SEASON_MAX, SEASON_MIN } from "../config.js";
import type { DatedSplitInput, SplitLine } from "../domain/plate.js";
import { listSplitLines } from "../domain/plate.js";
import { fitPriorWeight, leagueMean, shrink } from "../domain/shrink.js";
import type { AvailabilityState } from "../rules/availability.js";

export const PA_LOW_BELOW = 20;
export const PA_HIGH_AT = 100;

export const GRID_FIELDS = [
  "Reliever",
  "Availability",
  "Hitter",
  "Estimate",
  "PA",
  "PA confidence",
] as const;

export type PaConfidence = "low" | "medium" | "high";

export type GridHitter = {
  personId: number;
  name: string;
  pa: number;
};

export type GridCell =
  | { kind: "none"; text: "no data" }
  | {
      kind: "estimate";
      text: string;
      pa: number;
      onBase: number;
      confidence: PaConfidence;
      tooltip: string;
      estimate: number;
    };

export type GridRow = {
  personId: number;
  name: string;
  throws: "L" | "R";
  state: AvailabilityState;
  cells: GridCell[];
};

export type MatchupGrid = {
  date: string;
  gamePk: number;
  hitters: GridHitter[];
  rows: GridRow[];
};

export function estimateVsHand(
  plates: readonly DatedSplitInput[],
  pitcherId: number,
  batterHand: "L" | "R",
  beforeDate: string,
): { estimate: number; pa: number; confidence: PaConfidence } | null {
  const samples = new Map<number, CountPair>();
  for (const row of plates) {
    if (!row.countsInObp || row.officialDate >= beforeDate || row.batSide !== batterHand) {
      continue;
    }
    const group = samples.get(row.pitcherId) ?? { pa: 0, onBase: 0 };
    group.pa += 1;
    if (row.onBase) {
      group.onBase += 1;
    }
    samples.set(row.pitcherId, group);
  }
  const mine = samples.get(pitcherId);
  if (!mine || mine.pa === 0) {
    return null;
  }
  const rows = [...samples.values()];
  const shrunk = shrink(mine, leagueMean(rows), fitPriorWeight(rows));
  return { estimate: shrunk.estimate, pa: mine.pa, confidence: paConfidence(mine.pa) };
}

type CountPair = { pa: number; onBase: number };

export function paConfidence(pa: number): PaConfidence {
  if (pa < PA_LOW_BELOW) {
    return "low";
  }
  if (pa < PA_HIGH_AT) {
    return "medium";
  }
  return "high";
}

export function matchupGrid(input: {
  date: string;
  gamePk: number;
  relievers: readonly {
    personId: number;
    name: string;
    throws: "L" | "R" | null;
    state: AvailabilityState;
  }[];
  opponents: readonly { personId: number; name: string }[];
  plates: readonly DatedSplitInput[];
}): MatchupGrid {
  const before = input.plates.filter((row) => row.officialDate < input.date && row.countsInObp);
  const totals = new Map<number, number>();
  for (const row of before) {
    totals.set(row.batterId, (totals.get(row.batterId) ?? 0) + 1);
  }
  const hitters = input.opponents
    .map((hitter) => ({ ...hitter, pa: totals.get(hitter.personId) ?? 0 }))
    .filter((hitter) => hitter.pa > 0)
    .sort((left, right) => right.pa - left.pa || left.personId - right.personId)
    .slice(0, 9);
  const rows = input.relievers
    .filter((reliever) => reliever.throws === "L" || reliever.throws === "R")
    .map((reliever) => ({
      personId: reliever.personId,
      name: reliever.name,
      throws: reliever.throws as "L" | "R",
      state: reliever.state,
      cells: hitters.map((hitter) => cell(reliever.throws as "L" | "R", hitter.personId, before)),
    }));
  return { date: input.date, gamePk: input.gamePk, hitters, rows };
}

export function recommend(grid: MatchupGrid): {
  personId: number;
  name: string;
  state: "Available" | "Limited";
  mean: number;
  reason: string;
  lowConfidence: boolean;
}[] {
  const ranked = [];
  for (const row of grid.rows) {
    if (row.state === "Down") {
      continue;
    }
    const numbers = row.cells.filter((item) => item.kind === "estimate");
    if (numbers.length === 0) {
      continue;
    }
    const mean = numbers.reduce((sum, item) => sum + item.estimate, 0) / numbers.length;
    const lowConfidence = numbers.some((item) => item.confidence === "low");
    const noun = numbers.length === 1 ? "hitter" : "hitters";
    const reason = [
      `${row.state}. Mean shrunk rate ${mean.toFixed(3)} against ${numbers.length} ${noun}.`,
      "No data cells are left out.",
    ].join(" ");
    ranked.push({
      personId: row.personId,
      name: row.name,
      state: row.state,
      mean,
      reason,
      lowConfidence,
    });
  }
  return ranked.sort((left, right) => left.mean - right.mean || left.personId - right.personId);
}

function cell(hand: "L" | "R", batterId: number, rows: readonly DatedSplitInput[]): GridCell {
  const pairing = rows.filter((row) => row.pitchHand === hand);
  const groups = new Map<number, { pa: number; onBase: number }>();
  for (const row of pairing) {
    const group = groups.get(row.batterId) ?? { pa: 0, onBase: 0 };
    group.pa += 1;
    if (row.onBase) {
      group.onBase += 1;
    }
    groups.set(row.batterId, group);
  }
  const mine = groups.get(batterId);
  if (!mine || mine.pa === 0) {
    return { kind: "none", text: "no data" };
  }
  const samples = [...groups.values()];
  const mean = leagueMean(samples);
  const priorWeight = fitPriorWeight(samples);
  const estimate = shrink(mine, mean, priorWeight);
  const raw = mine.onBase / mine.pa;
  const lines: SplitLine[] = listSplitLines(
    rows.filter((row) => row.batterId === batterId && row.pitchHand === hand),
    { personIds: [batterId], role: "hitter" },
  );
  const window = lines.find((line) => line.season === "window");
  const tooltip = [
    `Batter ${batterId}`,
    `vs ${hand}`,
    `window ${SEASON_MIN}-${SEASON_MAX}`,
    `${window?.pa ?? mine.pa} PA`,
    `${window?.onBase ?? mine.onBase} on base`,
    `raw ${raw.toFixed(3)}`,
    `league mean ${mean.toFixed(3)}`,
    `prior weight ${priorWeight.toFixed(1)}`,
  ].join(", ");
  return {
    kind: "estimate",
    text: estimate.estimate.toFixed(3),
    pa: mine.pa,
    onBase: mine.onBase,
    confidence: paConfidence(mine.pa),
    tooltip,
    estimate: estimate.estimate,
  };
}
