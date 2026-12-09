import { dayBefore } from "./dates.js";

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
      if (stint.fromDate < snapshot.date) {
        next.push(closeStint(stint, snapshot.date));
      }
      continue;
    }
    if (!onThisTeam || changed(stint, player)) {
      if (stint.fromDate < snapshot.date) {
        next.push(closeStint(stint, snapshot.date));
      }
      continue;
    }
    next.push(stint);
    keptOpen.add(stint.personId);
  }

  for (const player of snapshot.players) {
    if (keptOpen.has(player.personId)) {
      continue;
    }
    next.push({
      personId: player.personId,
      teamId: snapshot.teamId,
      fromDate: snapshot.date,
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
