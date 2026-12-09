import type { AvailabilityState } from "./availability.js";
import type { BoardRow } from "./board.js";

export type ChangeBucket = "more" | "less" | "roster";

export type ChangeRow = {
  bucket: ChangeBucket;
  personId: number;
  name: string;
  reason: string;
};

export type RosterChange = {
  personId: number;
  name: string;
  status: string;
};

const RANK: Record<AvailabilityState, number> = {
  Available: 0,
  Limited: 1,
  Down: 2,
};

export function diffBoards(input: {
  today: readonly BoardRow[];
  previous: readonly BoardRow[];
  added: readonly RosterChange[];
  removed: readonly RosterChange[];
}): ChangeRow[] {
  const moved = new Set([
    ...input.added.map((row) => row.personId),
    ...input.removed.map((row) => row.personId),
  ]);
  const previousById = new Map(input.previous.map((row) => [row.personId, row]));
  const rows: ChangeRow[] = [];
  for (const today of input.today) {
    const previous = previousById.get(today.personId);
    if (!previous || moved.has(today.personId)) {
      continue;
    }
    if (RANK[today.state] < RANK[previous.state]) {
      rows.push({
        bucket: "more",
        personId: today.personId,
        name: today.name,
        reason: missing(previous.reasons, today.reasons),
      });
    } else if (RANK[today.state] > RANK[previous.state]) {
      rows.push({
        bucket: "less",
        personId: today.personId,
        name: today.name,
        reason: missing(today.reasons, previous.reasons),
      });
    }
  }
  for (const added of input.added) {
    rows.push({
      bucket: "roster",
      personId: added.personId,
      name: added.name,
      reason: `added, ${added.status}`,
    });
  }
  for (const removed of input.removed) {
    rows.push({
      bucket: "roster",
      personId: removed.personId,
      name: removed.name,
      reason: `removed, ${removed.status}`,
    });
  }
  return rows.sort((left, right) => {
    const order = bucketOrder(left.bucket) - bucketOrder(right.bucket);
    if (order !== 0) {
      return order;
    }
    return left.personId - right.personId;
  });
}

export function previousClubDate(
  games: readonly {
    officialDate: string;
    status: string;
    homeTeamId: number;
    awayTeamId: number;
    confidencePadding?: boolean;
  }[],
  clubId: number,
  today: string,
): string | null {
  let latest: string | null = null;
  for (const game of games) {
    if (game.homeTeamId !== clubId && game.awayTeamId !== clubId) {
      continue;
    }
    if (game.officialDate >= today) {
      continue;
    }
    if (game.confidencePadding) {
      continue;
    }
    const status = game.status.toLowerCase();
    if (status.includes("postpon") || status.includes("cancel")) {
      continue;
    }
    if (latest === null || game.officialDate > latest) {
      latest = game.officialDate;
    }
  }
  return latest;
}

export function activeRosterDelta(
  previous: readonly {
    personId: number;
    rosterType: string;
    statusDescription: string | null;
    statusCode: string | null;
  }[],
  today: readonly {
    personId: number;
    rosterType: string;
    statusDescription: string | null;
    statusCode: string | null;
  }[],
  names: ReadonlyMap<number, string>,
): { added: RosterChange[]; removed: RosterChange[] } {
  const before = new Map(
    previous.filter((row) => row.rosterType === "active").map((row) => [row.personId, row]),
  );
  const after = new Map(
    today.filter((row) => row.rosterType === "active").map((row) => [row.personId, row]),
  );
  const added: RosterChange[] = [];
  const removed: RosterChange[] = [];
  for (const [personId, stint] of after) {
    if (!before.has(personId)) {
      added.push({
        personId,
        name: names.get(personId) ?? `Person ${personId}`,
        status: statusText(stint),
      });
    }
  }
  for (const [personId, stint] of before) {
    if (!after.has(personId)) {
      removed.push({
        personId,
        name: names.get(personId) ?? `Person ${personId}`,
        status: statusText(stint),
      });
    }
  }
  return { added, removed };
}

function statusText(stint: {
  statusDescription: string | null;
  statusCode: string | null;
}): string {
  return stint.statusDescription ?? stint.statusCode ?? "unknown";
}

function missing(source: readonly string[], other: readonly string[]): string {
  const kept = new Set(other);
  return source.filter((reason) => !kept.has(reason)).join("; ");
}

function bucketOrder(bucket: ChangeBucket): number {
  switch (bucket) {
    case "more":
      return 0;
    case "less":
      return 1;
    case "roster":
      return 2;
    default: {
      const never: never = bucket;
      return never;
    }
  }
}
