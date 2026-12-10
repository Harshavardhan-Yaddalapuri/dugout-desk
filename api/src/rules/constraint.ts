import {
  type AsOf,
  type Availability,
  type AvailabilityState,
  calendarDaysBetween,
  type EngineAppearance,
} from "./availability.js";

export const CONSTRAINT_KINDS = [
  "pitch_cap",
  "no_back_to_back",
  "max_appearances_in_days",
] as const;

export type ConstraintKind = (typeof CONSTRAINT_KINDS)[number];

export type PitcherConstraint = {
  id: string;
  personId: number;
  kind: ConstraintKind;
  value: number | null;
  windowDays: number | null;
  startsOn: string;
  endsOn: string | null;
  reason: string;
  source: string;
};

const RANK: Record<AvailabilityState, number> = {
  Available: 0,
  Limited: 1,
  Down: 2,
};

export function isActive(row: PitcherConstraint, date: string): boolean {
  return row.startsOn <= date && (row.endsOn === null || row.endsOn >= date);
}

export function constraintLabel(row: PitcherConstraint): string {
  const head = labelHead(row);
  return `${head} (${row.reason}, from ${row.startsOn})`;
}

export function withConstraints(
  availability: Availability,
  constraints: readonly PitcherConstraint[],
  appearances: readonly EngineAppearance[],
  asOf: AsOf,
): Availability {
  const raised: string[] = [];
  const unchanged: string[] = [];
  let state = availability.state;
  for (const row of constraints) {
    if (!isActive(row, asOf.date)) {
      continue;
    }
    const floor = floorFor(row, appearances, asOf.date);
    if (floor === null) {
      continue;
    }
    const next = raise(state, floor);
    if (RANK[next] > RANK[state]) {
      raised.push(constraintLabel(row));
    } else {
      unchanged.push(constraintLabel(row));
    }
    state = next;
  }
  if (raised.length === 0 && unchanged.length === 0) {
    return availability;
  }
  return {
    ...availability,
    state,
    reasons: [...raised, ...availability.reasons, ...unchanged],
  };
}

export function parseConstraints(body: unknown): PitcherConstraint[] {
  if (!Array.isArray(body)) {
    throw new Error("constraints must be an array");
  }
  return body.map((row, index) => parseOne(row, index));
}

function labelHead(row: PitcherConstraint): string {
  switch (row.kind) {
    case "pitch_cap":
      return `pitch cap ${row.value}`;
    case "no_back_to_back":
      return "no back-to-back";
    case "max_appearances_in_days":
      return `max ${row.value} appearances in ${row.windowDays} days`;
    default: {
      const never: never = row.kind;
      return never;
    }
  }
}

function floorFor(
  row: PitcherConstraint,
  appearances: readonly EngineAppearance[],
  date: string,
): "Limited" | "Down" | null {
  switch (row.kind) {
    case "pitch_cap": {
      if (row.value === null) {
        return null;
      }
      const pitches = pitchesInWindow(appearances, date, row.windowDays ?? 1);
      return pitches >= row.value ? "Down" : "Limited";
    }
    case "no_back_to_back":
      return appearances.some((item) => calendarDaysBetween(item.date, date) === 1) ? "Down" : null;
    case "max_appearances_in_days": {
      if (row.value === null || row.windowDays === null) {
        return null;
      }
      const count = appearances.filter((item) => {
        const gap = calendarDaysBetween(item.date, date);
        return gap >= 1 && gap <= (row.windowDays ?? 0);
      }).length;
      return count >= row.value ? "Down" : null;
    }
    default: {
      const never: never = row.kind;
      return never;
    }
  }
}

function pitchesInWindow(
  appearances: readonly EngineAppearance[],
  date: string,
  days: number,
): number {
  let total = 0;
  for (const row of appearances) {
    const gap = calendarDaysBetween(row.date, date);
    if (
      gap < 1 ||
      gap > days ||
      row.pitches === null ||
      !Number.isInteger(row.pitches) ||
      row.pitches < 0
    ) {
      continue;
    }
    total += row.pitches;
  }
  return total;
}

function raise(state: AvailabilityState, floor: "Limited" | "Down"): AvailabilityState {
  return RANK[floor] > RANK[state] ? floor : state;
}

function parseOne(row: unknown, index: number): PitcherConstraint {
  if (typeof row !== "object" || row === null) {
    throw new Error(`constraint ${index} is not an object`);
  }
  const record = row as Record<string, unknown>;
  const kind = record.kind;
  if (!CONSTRAINT_KINDS.includes(kind as ConstraintKind)) {
    throw new Error(`constraint ${index} has an unknown kind`);
  }
  const id = text(record.id, index, "id");
  const personId = whole(record.personId, index, "personId");
  const startsOn = text(record.startsOn, index, "startsOn");
  const reason = text(record.reason, index, "reason");
  const source = text(record.source, index, "source");
  return {
    id,
    personId,
    kind: kind as ConstraintKind,
    value: nullableWhole(record.value, index, "value"),
    windowDays: nullableWhole(record.windowDays, index, "windowDays"),
    startsOn,
    endsOn: record.endsOn === null ? null : text(record.endsOn, index, "endsOn"),
    reason,
    source,
  };
}

function text(value: unknown, index: number, field: string): string {
  if (typeof value !== "string" || value.length === 0) {
    throw new Error(`constraint ${index} is missing ${field}`);
  }
  return value;
}

function whole(value: unknown, index: number, field: string): number {
  if (typeof value !== "number" || !Number.isInteger(value)) {
    throw new Error(`constraint ${index} is missing ${field}`);
  }
  return value;
}

function nullableWhole(value: unknown, index: number, field: string): number | null {
  if (value === null) {
    return null;
  }
  return whole(value, index, field);
}
