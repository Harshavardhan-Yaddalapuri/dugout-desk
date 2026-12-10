import { isCalendarDate } from "../mlb/window.js";
import type { AvailabilityState } from "./availability.js";
import type { BoardPitcher, BoardRow } from "./board.js";
import { boardRows } from "./board.js";
import type { PitcherConstraint } from "./constraint.js";
import type { Rules } from "./defaults.js";

export type UsageState = {
  pitchers: readonly BoardPitcher[];
  rules: Rules;
  constraints?: readonly PitcherConstraint[];
};

export type UsageProposal = {
  personId: number;
  pitches: number;
  date: string;
};

export type UsageCounts = Record<AvailabilityState, number>;

export type UsageChange = {
  personId: number;
  name: string;
  before: AvailabilityState;
  after: AvailabilityState;
};

export type UsageDay = {
  date: string;
  arm: { before: AvailabilityState; after: AvailabilityState };
  before: UsageCounts;
  after: UsageCounts;
  changed: UsageChange[];
};

export function projectUsage(state: UsageState, proposal: UsageProposal, days = 3): UsageDay[] {
  const used = state.pitchers.map((pitcher) =>
    pitcher.personId === proposal.personId ? addOuting(pitcher, proposal) : pitcher,
  );
  const daysOut: UsageDay[] = [];
  for (let offset = 1; offset <= days; offset += 1) {
    const date = shiftDate(proposal.date, offset);
    const asOf = { date };
    const options = { constraints: state.constraints };
    const before = boardRows(state.pitchers, asOf, state.rules, options);
    const after = boardRows(used, asOf, state.rules, options);
    const earlier = before.find((row) => row.personId === proposal.personId);
    const later = after.find((row) => row.personId === proposal.personId);
    daysOut.push({
      date,
      arm: {
        before: earlier?.state ?? "Down",
        after: later?.state ?? "Down",
      },
      before: counts(before),
      after: counts(after),
      changed: changes(before, after),
    });
  }
  return daysOut;
}

export function parseCostQuery(input: {
  date?: string;
  gamePk?: string;
  pitcher?: string;
  pitches?: string;
}):
  | { ok: true; date: string; gamePk: number; pitcher: number; pitches: number }
  | { ok: false; message: string } {
  if (!input.date || !isCalendarDate(input.date)) {
    return { ok: false, message: "date must be a real calendar day" };
  }
  const gamePk = Number(input.gamePk);
  const pitcher = Number(input.pitcher);
  if (!Number.isInteger(gamePk) || !Number.isInteger(pitcher)) {
    return { ok: false, message: "gamePk and pitcher must be integers" };
  }
  if (input.pitches === undefined || !/^\d+$/.test(input.pitches)) {
    return { ok: false, message: "pitches must be a whole number from 1 to 120" };
  }
  const pitches = Number(input.pitches);
  if (pitches < 1 || pitches > 120) {
    return { ok: false, message: "pitches must be a whole number from 1 to 120" };
  }
  return { ok: true, date: input.date, gamePk, pitcher, pitches };
}

export function rejectProposal(rows: readonly BoardRow[], personId: number): string | null {
  const row = rows.find((item) => item.personId === personId);
  if (!row) {
    return "unknown pitcher";
  }
  if (row.state === "Down") {
    return "pitcher is Down";
  }
  return null;
}

function addOuting(pitcher: BoardPitcher, proposal: UsageProposal): BoardPitcher {
  return {
    ...pitcher,
    appearances: [
      ...pitcher.appearances,
      {
        id: 0,
        gamePk: 0,
        date: proposal.date,
        pitches: proposal.pitches,
        battersFaced: 0,
        isStarter: false,
      },
    ],
  };
}

function counts(rows: readonly BoardRow[]): UsageCounts {
  return {
    Available: rows.filter((row) => row.state === "Available").length,
    Limited: rows.filter((row) => row.state === "Limited").length,
    Down: rows.filter((row) => row.state === "Down").length,
  };
}

function changes(before: readonly BoardRow[], after: readonly BoardRow[]): UsageChange[] {
  const changed: UsageChange[] = [];
  for (const row of after) {
    const earlier = before.find((item) => item.personId === row.personId);
    if (!earlier || earlier.state === row.state) {
      continue;
    }
    changed.push({
      personId: row.personId,
      name: row.name,
      before: earlier.state,
      after: row.state,
    });
  }
  return changed;
}

function shiftDate(iso: string, delta: number): string {
  const utc = new Date(`${iso}T00:00:00Z`);
  utc.setUTCDate(utc.getUTCDate() + delta);
  return utc.toISOString().slice(0, 10);
}
