export type Role = "BATTER" | "PITCHER";
export type Hand = "L" | "R";
export type BasesFilter =
  | "EMPTY"
  | "RISP"
  | "LOADED"
  | "FIRST"
  | "SECOND"
  | "THIRD";
export type HomeAway = "HOME" | "AWAY";

export type Subject =
  | { kind: "league" }
  | { kind: "player"; id: string }
  | { kind: "team"; id: string };

export type SplitFilter = {
  role: Role;
  subject: Subject;
  seasons: number[];
  batterHand: Hand | null;
  pitcherHand: Hand | null;
  basesState: BasesFilter | null;
  outs: number[] | null;
  inningFrom: number | null;
  inningTo: number | null;
  homeAway: HomeAway | null;
  parkId: string | null;
};

export type SplitEvent = {
  season: number;
  isPa: boolean;
  batterId: string;
  pitcherId: string;
  batHand: Hand | null;
  pitHand: Hand | null;
  basesState: number;
  outs: number;
  inning: number;
  half: 0 | 1;
  parkId: string;
  homeTeam: string;
  awayTeam: string;
};

export function basesMatch(state: number, filter: BasesFilter): boolean {
  switch (filter) {
    case "EMPTY":
      return state === 0;
    case "LOADED":
      return state === 7;
    case "FIRST":
      return (state & 1) !== 0;
    case "SECOND":
      return (state & 2) !== 0;
    case "THIRD":
      return (state & 4) !== 0;
    case "RISP":
      return (state & 6) !== 0;
    default: {
      const never: never = filter;
      return never;
    }
  }
}

function sideMatches(event: SplitEvent, filter: SplitFilter): boolean {
  const subject = filter.subject;
  if (subject.kind === "league") {
    return true;
  }
  if (subject.kind === "player") {
    return filter.role === "BATTER"
      ? event.batterId === subject.id
      : event.pitcherId === subject.id;
  }
  if (subject.kind === "team") {
    const battingIsSubject =
      (event.half === 1 && event.homeTeam === subject.id) ||
      (event.half === 0 && event.awayTeam === subject.id);
    return filter.role === "BATTER" ? battingIsSubject : !battingIsSubject;
  }
  const never: never = subject;
  return never;
}

function homeAwayMatches(event: SplitEvent, filter: SplitFilter): boolean {
  if (filter.homeAway === null) {
    return true;
  }
  const battingAtHome = event.half === 1;
  const subjectAtHome =
    filter.role === "BATTER" ? battingAtHome : !battingAtHome;
  return filter.homeAway === "HOME" ? subjectAtHome : !subjectAtHome;
}

export function eventMatches(event: SplitEvent, filter: SplitFilter): boolean {
  if (!filter.seasons.includes(event.season)) {
    return false;
  }
  if (!sideMatches(event, filter)) {
    return false;
  }
  if (filter.batterHand !== null && event.batHand !== filter.batterHand) {
    return false;
  }
  if (filter.pitcherHand !== null && event.pitHand !== filter.pitcherHand) {
    return false;
  }
  if (
    filter.basesState !== null &&
    !basesMatch(event.basesState, filter.basesState)
  ) {
    return false;
  }
  if (
    filter.outs !== null &&
    filter.outs.length > 0 &&
    !filter.outs.includes(event.outs)
  ) {
    return false;
  }
  if (filter.inningFrom !== null && event.inning < filter.inningFrom) {
    return false;
  }
  if (filter.inningTo !== null && event.inning > filter.inningTo) {
    return false;
  }
  if (!homeAwayMatches(event, filter)) {
    return false;
  }
  if (filter.parkId !== null && event.parkId !== filter.parkId) {
    return false;
  }
  return true;
}

export function plateAppearances(
  events: SplitEvent[],
  filter: SplitFilter,
): number {
  let count = 0;
  for (const event of events) {
    if (event.isPa && eventMatches(event, filter)) {
      count += 1;
    }
  }
  return count;
}
