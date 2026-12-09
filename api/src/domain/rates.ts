import { LOW_PA_THRESHOLD, WOBA_WEIGHTS } from "../config.js";

export type Counting = {
  pa: number;
  ab: number;
  h: number;
  hr: number;
  bb: number;
  ibb: number;
  hbp: number;
  sf: number;
  singles: number;
  doubles: number;
  triples: number;
  so: number;
  reRuns: number;
};

export type RateLine = {
  avg: number | null;
  obp: number | null;
  slg: number | null;
  ops: number | null;
  woba: number | null;
  reRuns: number;
  sampleWarning: "LOW_PA" | null;
};

function divide(numerator: number, denominator: number): number | null {
  if (denominator === 0) {
    return null;
  }
  return numerator / denominator;
}

export function rateLine(counts: Counting, lowPa = LOW_PA_THRESHOLD): RateLine {
  const avg = divide(counts.h, counts.ab);
  const obp = divide(
    counts.h + counts.bb + counts.hbp,
    counts.ab + counts.bb + counts.hbp + counts.sf,
  );
  const totalBases =
    counts.singles + 2 * counts.doubles + 3 * counts.triples + 4 * counts.hr;
  const slg = divide(totalBases, counts.ab);
  const ops = avg === null || obp === null || slg === null ? null : obp + slg;
  const unintentionalWalks = counts.bb - counts.ibb;
  const wobaNumerator =
    WOBA_WEIGHTS.ubb * unintentionalWalks +
    WOBA_WEIGHTS.hbp * counts.hbp +
    WOBA_WEIGHTS.single * counts.singles +
    WOBA_WEIGHTS.double * counts.doubles +
    WOBA_WEIGHTS.triple * counts.triples +
    WOBA_WEIGHTS.hr * counts.hr;
  const woba = divide(
    wobaNumerator,
    counts.ab + counts.bb - counts.ibb + counts.sf + counts.hbp,
  );
  return {
    avg,
    obp,
    slg,
    ops,
    woba,
    reRuns: counts.reRuns,
    sampleWarning: counts.pa < lowPa ? "LOW_PA" : null,
  };
}
