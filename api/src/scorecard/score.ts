import { createHash } from "node:crypto";
import type { StatsRepository } from "../repository/stats.js";
import {
  type AvailabilityState,
  countsBefore,
  evaluateAvailability,
  type RuleId,
} from "../rules/availability.js";
import { type BoardPitcher, boardRows } from "../rules/board.js";
import type { Rules } from "../rules/defaults.js";

export type Outcome = "hit" | "miss" | "unjudged" | "incomplete";

export type ScorecardEntry = {
  gamePk: number;
  personId: number;
  name: string;
  asOfDate: string;
  verdict: AvailabilityState;
  drivingRule: RuleId | null;
  appeared: boolean;
  pitches: number | null;
  outcome: Outcome;
  rulesHash: string;
};

export type ScorecardReport = {
  from: string;
  to: string;
  rulesHash: string;
  hits: number;
  misses: number;
  n: number;
  accuracy: string | null;
  available: { calls: number; appeared: number };
  limited: { calls: number; appeared: number };
  incomplete: number;
  months: MonthRollup[];
  entries: ScorecardEntry[];
};

export type MonthRollup = {
  month: string;
  hits: number;
  misses: number;
  n: number;
  accuracy: string | null;
};

type GameSlice = {
  gamePk: number;
  date: string;
  startTimeUtc: string | null;
};

export function rulesHash(rules: Rules): string {
  const body = JSON.stringify(rules, Object.keys(rules).sort());
  return createHash("sha256").update(body).digest("hex");
}

export function classifyOutcome(input: {
  state: AvailabilityState;
  completeness: "complete" | "partial";
  appeared: boolean;
}): Outcome {
  if (input.completeness === "partial") {
    return "incomplete";
  }
  if (input.state === "Down") {
    return input.appeared ? "miss" : "hit";
  }
  return "unjudged";
}

export function scorePitcherGame(input: {
  pitcher: BoardPitcher;
  game: GameSlice;
  appeared: { pitches: number | null } | null;
  rules: Rules;
}): ScorecardEntry {
  const asOf = {
    date: input.game.date,
    gamePk: input.game.gamePk,
    startTimeUtc: input.game.startTimeUtc,
  };
  const appearances = input.pitcher.appearances.filter((row) => countsBefore(row, asOf, "strict"));
  const availability = evaluateAvailability(appearances, asOf, input.rules, {
    sameDayOrder: "strict",
  });
  const appeared = input.appeared !== null;
  return {
    gamePk: input.game.gamePk,
    personId: input.pitcher.personId,
    name: input.pitcher.name,
    asOfDate: input.game.date,
    verdict: availability.state,
    drivingRule: availability.state === "Available" ? null : (availability.ruleIds[0] ?? null),
    appeared,
    pitches: input.appeared === null ? null : input.appeared.pitches,
    outcome: classifyOutcome({
      state: availability.state,
      completeness: availability.completeness,
      appeared,
    }),
    rulesHash: rulesHash(input.rules),
  };
}

export function scoreGame(input: {
  pitchers: readonly BoardPitcher[];
  game: GameSlice;
  appearances: readonly { personId: number; pitches: number | null }[];
  rules: Rules;
}): ScorecardEntry[] {
  const asOf = {
    date: input.game.date,
    gamePk: input.game.gamePk,
    startTimeUtc: input.game.startTimeUtc,
  };
  const rows = boardRows(input.pitchers, asOf, input.rules, { sameDayOrder: "strict" });
  return rows.map((row) => {
    const pitcher = input.pitchers.find((item) => item.personId === row.personId);
    if (!pitcher) {
      throw new Error(`board row ${row.personId} has no pitcher`);
    }
    const appearance = input.appearances.find((item) => item.personId === row.personId) ?? null;
    return scorePitcherGame({
      pitcher,
      game: input.game,
      appeared: appearance === null ? null : { pitches: appearance.pitches },
      rules: input.rules,
    });
  });
}

export type ClubPitchers = BoardPitcher[] & { boardRefreshedAt: string | null };

export async function loadClubPitchers(
  repo: StatsRepository,
  clubId: number,
  asOf: string,
  source: "table" | "board" = "table",
): Promise<ClubPitchers> {
  const stints = await repo.listRosterStints(clubId, asOf);
  const personIds = [
    ...new Set(
      stints.filter((stint) => stint.rosterType === "active").map((stint) => stint.personId),
    ),
  ];
  const logs =
    source === "board"
      ? await repo.listBoardAppearances(personIds, asOf)
      : await repo.listPersonAppearances(personIds, asOf);
  const people = new Map((await repo.listPeople(personIds)).map((person) => [person.id, person]));
  const year = Number(asOf.slice(0, 4));
  const pitchers: ClubPitchers = Object.assign([] as BoardPitcher[], {
    boardRefreshedAt: logs.find((row) => row.boardRefreshedAt)?.boardRefreshedAt ?? null,
  });
  for (const personId of personIds) {
    const person = people.get(personId);
    const appearances = logs.filter((row) => row.personId === personId);
    pitchers.push({
      personId,
      name: person?.fullName ?? `Person ${personId}`,
      onActiveRoster: true,
      seasonAppearances: appearances.filter((row) => row.season === year).length,
      appearances: appearances.map((row) => ({
        id: row.id,
        gamePk: row.gamePk,
        date: row.officialDate,
        pitches: row.pitches,
        battersFaced: row.battersFaced,
        isStarter: row.isStarter,
        startTimeUtc: row.startTimeUtc,
      })),
    });
  }
  return pitchers;
}

export async function scoreRange(
  repo: StatsRepository,
  input: { clubId: number; from: string; to: string; rules: Rules },
): Promise<ScorecardEntry[]> {
  const games = await repo.listTeamGames(input.clubId, input.from, input.to);
  const pitchersByDate = new Map<string, BoardPitcher[]>();
  const entries: ScorecardEntry[] = [];
  for (const game of games) {
    if (game.confidencePadding || !game.status.toLowerCase().includes("final")) {
      continue;
    }
    let pitchers = pitchersByDate.get(game.officialDate);
    if (!pitchers) {
      pitchers = await loadClubPitchers(repo, input.clubId, game.officialDate);
      pitchersByDate.set(game.officialDate, pitchers);
    }
    const appearances = await repo.listAppearances(game.gamePk);
    entries.push(
      ...scoreGame({
        pitchers,
        game: {
          gamePk: game.gamePk,
          date: game.officialDate,
          startTimeUtc: game.startTimeUtc,
        },
        appearances,
        rules: input.rules,
      }),
    );
  }
  return entries.sort(compareEntries);
}

export function mergeEntries(
  existing: readonly ScorecardEntry[],
  incoming: readonly ScorecardEntry[],
): ScorecardEntry[] {
  const map = new Map<string, ScorecardEntry>();
  for (const row of existing) {
    map.set(entryKey(row), row);
  }
  for (const row of incoming) {
    map.set(entryKey(row), row);
  }
  return [...map.values()].sort(compareEntries);
}

export function rollup(
  entries: readonly ScorecardEntry[],
  input: { from: string; to: string; rulesHash: string },
): ScorecardReport {
  const totals = emptyTotals();
  const byMonth = new Map<string, Totals>();
  for (const entry of entries) {
    addEntry(totals, entry);
    const month = entry.asOfDate.slice(0, 7);
    const bucket = byMonth.get(month) ?? emptyTotals();
    addEntry(bucket, entry);
    byMonth.set(month, bucket);
  }
  return {
    from: input.from,
    to: input.to,
    rulesHash: input.rulesHash,
    hits: totals.hits,
    misses: totals.misses,
    n: totals.hits + totals.misses,
    accuracy: accuracy(totals.hits, totals.misses),
    available: { calls: totals.available, appeared: totals.availableAppeared },
    limited: { calls: totals.limited, appeared: totals.limitedAppeared },
    incomplete: totals.incomplete,
    months: [...byMonth.keys()].sort().map((month) => {
      const bucket = byMonth.get(month) ?? emptyTotals();
      return {
        month,
        hits: bucket.hits,
        misses: bucket.misses,
        n: bucket.hits + bucket.misses,
        accuracy: accuracy(bucket.hits, bucket.misses),
      };
    }),
    entries: [...entries].sort(compareEntries),
  };
}

export function scorecardHeadline(report: ScorecardReport): string {
  const hits = countWord(report.hits, "hit", "hits");
  const misses = countWord(report.misses, "miss", "misses");
  const accuracy = report.accuracy ?? "none";
  return `Down-call accuracy ${accuracy} on n = ${report.n} from ${report.from} to ${report.to} (${hits}, ${misses}).`;
}

function countWord(count: number, singular: string, plural: string): string {
  return `${count} ${count === 1 ? singular : plural}`;
}

export function canonicalScorecard(report: ScorecardReport): string {
  return `${JSON.stringify(sortValue(report), null, 2)}\n`;
}

function accuracy(hits: number, misses: number): string | null {
  const n = hits + misses;
  if (n === 0) {
    return null;
  }
  return (hits / n).toFixed(3);
}

type Totals = {
  hits: number;
  misses: number;
  available: number;
  availableAppeared: number;
  limited: number;
  limitedAppeared: number;
  incomplete: number;
};

function emptyTotals(): Totals {
  return {
    hits: 0,
    misses: 0,
    available: 0,
    availableAppeared: 0,
    limited: 0,
    limitedAppeared: 0,
    incomplete: 0,
  };
}

function addEntry(totals: Totals, entry: ScorecardEntry): void {
  switch (entry.outcome) {
    case "hit":
      totals.hits += 1;
      return;
    case "miss":
      totals.misses += 1;
      return;
    case "incomplete":
      totals.incomplete += 1;
      return;
    case "unjudged":
      if (entry.verdict === "Available") {
        totals.available += 1;
        if (entry.appeared) {
          totals.availableAppeared += 1;
        }
        return;
      }
      if (entry.verdict === "Limited") {
        totals.limited += 1;
        if (entry.appeared) {
          totals.limitedAppeared += 1;
        }
        return;
      }
      throw new Error(`unjudged Down entry for ${entry.personId}`);
    default: {
      const never: never = entry.outcome;
      throw new Error(never);
    }
  }
}

function entryKey(entry: ScorecardEntry): string {
  return `${entry.gamePk}:${entry.personId}:${entry.rulesHash}`;
}

function compareEntries(left: ScorecardEntry, right: ScorecardEntry): number {
  if (left.gamePk !== right.gamePk) {
    return left.gamePk - right.gamePk;
  }
  if (left.personId !== right.personId) {
    return left.personId - right.personId;
  }
  return left.rulesHash < right.rulesHash ? -1 : left.rulesHash > right.rulesHash ? 1 : 0;
}

function sortValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(sortValue);
  }
  if (value !== null && typeof value === "object") {
    const record = value as Record<string, unknown>;
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(record).sort()) {
      sorted[key] = sortValue(record[key]);
    }
    return sorted;
  }
  return value;
}
