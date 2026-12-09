import { dayAfter, dayBefore } from "./dates.js";

export type StintRow = {
  personId: number;
  teamId: number;
  fromDate: string;
  toDate: string | null;
  rosterType: string;
  position: string;
  statusCode: string | null;
  statusDescription: string | null;
};

export type RosterPlayerChange = {
  personId: number;
  position: string;
  statusCode: string | null;
  statusDescription: string | null;
};

export type RosterSnapshot = {
  teamId: number;
  rosterType: string;
  date: string;
  players: RosterPlayerChange[];
};

export function stintsFromHistory(snapshots: readonly RosterSnapshot[]): StintRow[] {
  const byKey = new Map<string, RosterSnapshot>();
  for (const snapshot of snapshots) {
    byKey.set(`${snapshot.rosterType}|${snapshot.teamId}|${snapshot.date}`, snapshot);
  }
  const ordered = [...byKey.values()].sort((left, right) => {
    if (left.date !== right.date) {
      return left.date < right.date ? -1 : 1;
    }
    return left.teamId - right.teamId;
  });
  let rows: StintRow[] = [];
  for (const snapshot of ordered) {
    rows = applySnapshot(rows, snapshot);
  }
  return rows;
}

export function applySnapshot(existing: readonly StintRow[], snapshot: RosterSnapshot): StintRow[] {
  const others = existing.filter((row) => row.rosterType !== snapshot.rosterType);
  const closed = existing.filter(
    (row) => row.rosterType === snapshot.rosterType && row.toDate !== null,
  );
  const open = existing.filter(
    (row) => row.rosterType === snapshot.rosterType && row.toDate === null,
  );
  const players = new Map(snapshot.players.map((player) => [player.personId, player]));
  const next: StintRow[] = [...closed];
  const keptOpen = new Set<number>();

  for (const stint of open) {
    const player = players.get(stint.personId);
    const onThisTeam = stint.teamId === snapshot.teamId;
    if (!player) {
      if (!onThisTeam) {
        next.push(stint);
        continue;
      }
      next.push(closeStint(stint, snapshot.date));
      continue;
    }
    if (onThisTeam && !changed(stint, player)) {
      next.push(stint);
      keptOpen.add(stint.personId);
      continue;
    }
    if (onThisTeam && stint.fromDate === snapshot.date) {
      continue;
    }
    next.push(closeStint(stint, snapshot.date));
  }

  for (const player of snapshot.players) {
    if (keptOpen.has(player.personId)) {
      continue;
    }
    const leftAnotherTeamToday = next.some(
      (row) =>
        row.personId === player.personId &&
        row.rosterType === snapshot.rosterType &&
        row.teamId !== snapshot.teamId &&
        row.fromDate === snapshot.date &&
        row.toDate === snapshot.date,
    );
    const fromDate = leftAnotherTeamToday ? dayAfter(snapshot.date) : snapshot.date;
    const already = next.some(
      (row) =>
        row.personId === player.personId &&
        row.teamId === snapshot.teamId &&
        row.rosterType === snapshot.rosterType &&
        row.fromDate === fromDate,
    );
    if (already) {
      continue;
    }
    next.push({
      personId: player.personId,
      teamId: snapshot.teamId,
      fromDate,
      toDate: null,
      rosterType: snapshot.rosterType,
      position: player.position,
      statusCode: player.statusCode,
      statusDescription: player.statusDescription,
    });
  }

  return [...others, ...next];
}

function changed(stint: StintRow, player: RosterPlayerChange): boolean {
  return (
    stint.position !== player.position ||
    stint.statusCode !== player.statusCode ||
    stint.statusDescription !== player.statusDescription
  );
}

function closeStint(stint: StintRow, snapshotDate: string): StintRow {
  const prior = dayBefore(snapshotDate);
  let toDate = prior;
  if (stint.fromDate > prior) {
    toDate = stint.fromDate;
  }
  return { ...stint, toDate };
}
