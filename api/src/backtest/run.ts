import { fitPriorWeight, leagueMean, shrink } from "../domain/shrink.js";
import type { EngineAppearance } from "../rules/availability.js";
import type { BoardPitcher } from "../rules/board.js";
import { defaultRules } from "../rules/defaults.js";
import { rollup, scoreGame } from "../scorecard/score.js";

export const BACKTEST_SEED = 20231209;

export type PitchHand = "L" | "R";

export type SyntheticPa = {
  date: string;
  batterId: number;
  pitchHand: PitchHand;
  onBase: boolean;
};

type Hitter = {
  id: number;
  vsL: number;
  vsR: number;
};

const HITTERS: readonly Hitter[] = [
  { id: 1, vsL: 0.22, vsR: 0.48 },
  { id: 2, vsL: 0.5, vsR: 0.24 },
  { id: 3, vsL: 0.2, vsR: 0.44 },
  { id: 4, vsL: 0.46, vsR: 0.18 },
  { id: 5, vsL: 0.28, vsR: 0.52 },
  { id: 6, vsL: 0.54, vsR: 0.26 },
];

const HANDS: readonly PitchHand[] = ["L", "R"];

export type CalibrationBin = {
  bin: number;
  meanPredicted: number | null;
  observed: number | null;
  n: number;
};

export type ScoredModel = {
  logLoss: number;
  brier: number;
  calibration: CalibrationBin[];
};

export type Prediction = {
  date: string;
  batterId: number;
  pitchHand: PitchHand;
  onBase: boolean;
  estimate: number;
  baseline: number;
};

export type BacktestReport = {
  label: "synthetic fixture season, not real MLB results";
  seed: number;
  design: string;
  model: ScoredModel;
  baseline: ScoredModel;
  scorecard: {
    from: string;
    to: string;
    seasons: number[];
    hits: number;
    misses: number;
    n: number;
    accuracy: string | null;
  };
  predictions: Prediction[];
};

const DESIGN =
  "Priors are refit from every plate appearance dated before the game. The estimate is the hitter rate against the pitcher hand, shrunk to that pairing's league mean. There is no pitcher term.";

export function generateSeason(seed: number): SyntheticPa[] {
  const random = mulberry32(seed);
  const rows: SyntheticPa[] = [];
  for (const year of [2023, 2024, 2025]) {
    const games = year === 2025 ? 24 : 16;
    for (let game = 0; game < games; game += 1) {
      const date = shiftDate(`${year}-04-03`, game * 3);
      for (const hitter of HITTERS) {
        const pitchHand = HANDS[(game + hitter.id) % 2] ?? "R";
        const rate = pitchHand === "L" ? hitter.vsL : hitter.vsR;
        rows.push({
          date,
          batterId: hitter.id,
          pitchHand,
          onBase: random() < rate,
        });
      }
    }
  }
  return rows;
}

export function scoreSeason(rows: readonly SyntheticPa[]): BacktestReport {
  const scored = rows
    .filter((row) => row.date.startsWith("2025-"))
    .map((row) => predict(row, rows));
  return {
    label: "synthetic fixture season, not real MLB results",
    seed: BACKTEST_SEED,
    design: DESIGN,
    model: metrics(scored.map((row) => ({ p: row.estimate, y: row.onBase }))),
    baseline: metrics(scored.map((row) => ({ p: row.baseline, y: row.onBase }))),
    scorecard: syntheticScorecard(),
    predictions: scored,
  };
}

export function canonicalBacktest(report: BacktestReport): string {
  return `${JSON.stringify(sortKeys(report), null, 2)}\n`;
}

export function runBacktest(seed = BACKTEST_SEED): string {
  return canonicalBacktest(scoreSeason(generateSeason(seed)));
}

function predict(row: SyntheticPa, rows: readonly SyntheticPa[]): Prediction {
  const prior = rows.filter((item) => item.date < row.date && item.pitchHand === row.pitchHand);
  const groups = new Map<number, { pa: number; onBase: number }>();
  for (const item of prior) {
    const group = groups.get(item.batterId) ?? { pa: 0, onBase: 0 };
    group.pa += 1;
    if (item.onBase) {
      group.onBase += 1;
    }
    groups.set(item.batterId, group);
  }
  const samples = [...groups.values()];
  const mean = leagueMean(samples);
  const priorWeight = samples.length === 0 ? 100 : fitPriorWeight(samples);
  const mine = groups.get(row.batterId) ?? { pa: 0, onBase: 0 };
  const estimate = mine.pa === 0 ? mean : shrink(mine, mean, priorWeight).estimate;
  return {
    date: row.date,
    batterId: row.batterId,
    pitchHand: row.pitchHand,
    onBase: row.onBase,
    estimate: round6(estimate),
    baseline: round6(mean),
  };
}

function metrics(rows: readonly { p: number; y: boolean }[]): ScoredModel {
  let logLoss = 0;
  let brier = 0;
  const bins = Array.from({ length: 10 }, (_, bin) => ({
    bin,
    predicted: 0,
    observed: 0,
    n: 0,
  }));
  for (const row of rows) {
    const p = Math.min(1 - 1e-6, Math.max(1e-6, row.p));
    const y = row.y ? 1 : 0;
    logLoss += -(y * Math.log(p) + (1 - y) * Math.log(1 - p));
    brier += (p - y) ** 2;
    const index = Math.min(9, Math.floor(row.p * 10));
    const bin = bins[index];
    if (!bin) {
      continue;
    }
    bin.predicted += row.p;
    bin.observed += y;
    bin.n += 1;
  }
  const n = rows.length;
  return {
    logLoss: round6(n === 0 ? 0 : logLoss / n),
    brier: round6(n === 0 ? 0 : brier / n),
    calibration: bins.map((bin) => ({
      bin: bin.bin,
      meanPredicted: bin.n === 0 ? null : round6(bin.predicted / bin.n),
      observed: bin.n === 0 ? null : round6(bin.observed / bin.n),
      n: bin.n,
    })),
  };
}

function syntheticScorecard(): BacktestReport["scorecard"] {
  const dates = ["2023-06-15", "2024-06-15", "2025-06-15"];
  const entries = dates.flatMap((date) => {
    const yesterday = shiftDate(date, -1);
    const earlier = shiftDate(date, -2);
    const pitchers: BoardPitcher[] = [
      pitcher(801, "Down Miss", [app(1, yesterday, 40)]),
      pitcher(802, "Down Hit", [app(2, yesterday, 12), app(3, earlier, 12)]),
      pitcher(803, "Open", []),
    ];
    return scoreGame({
      pitchers,
      game: { gamePk: Number(date.slice(0, 4)), date, startTimeUtc: `${date}T23:00:00.000Z` },
      appearances: [
        { personId: 801, pitches: 15 },
        { personId: 803, pitches: 10 },
      ],
      rules: defaultRules,
    });
  });
  const report = rollup(entries, {
    from: dates[0] ?? "2023-06-15",
    to: dates[2] ?? "2025-06-15",
    rulesHash: "synthetic",
  });
  return {
    from: report.from,
    to: report.to,
    seasons: [2023, 2024, 2025],
    hits: report.hits,
    misses: report.misses,
    n: report.n,
    accuracy: report.accuracy,
  };
}

function pitcher(personId: number, name: string, appearances: EngineAppearance[]): BoardPitcher {
  return {
    personId,
    name,
    onActiveRoster: true,
    seasonAppearances: 10,
    appearances,
  };
}

function app(id: number, date: string, pitches: number): EngineAppearance {
  return {
    id,
    gamePk: id,
    date,
    pitches,
    battersFaced: 4,
    isStarter: false,
    startTimeUtc: `${date}T20:00:00.000Z`,
  };
}

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shiftDate(isoDate: string, days: number): string {
  const year = Number(isoDate.slice(0, 4));
  const month = Number(isoDate.slice(5, 7));
  const day = Number(isoDate.slice(8, 10));
  const utc = new Date(Date.UTC(year, month - 1, day));
  utc.setUTCDate(utc.getUTCDate() + days);
  return utc.toISOString().slice(0, 10);
}

function round6(value: number): number {
  return Math.round(value * 1e6) / 1e6;
}

function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(sortKeys);
  }
  if (value !== null && typeof value === "object") {
    const record = value as Record<string, unknown>;
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(record).sort()) {
      sorted[key] = sortKeys(record[key]);
    }
    return sorted;
  }
  return value;
}
