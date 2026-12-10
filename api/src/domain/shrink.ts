export type CountPair = {
  pa: number;
  onBase: number;
};

export type ShrinkEstimate = {
  estimate: number;
  pa: number;
  onBase: number;
  mean: number;
  priorWeight: number;
};

const PRIOR_MIN = 20;
const PRIOR_MAX = 100;

export function leagueMean(rows: readonly CountPair[]): number {
  let pa = 0;
  let onBase = 0;
  for (const row of rows) {
    pa += row.pa;
    onBase += row.onBase;
  }
  if (pa === 0) {
    return 0;
  }
  return onBase / pa;
}

export function fitPriorWeight(rows: readonly CountPair[]): number {
  const usable = rows.filter((row) => row.pa > 0);
  if (usable.length < 2) {
    return PRIOR_MAX;
  }
  const nSum = usable.reduce((sum, row) => sum + row.pa, 0);
  const ySum = usable.reduce((sum, row) => sum + row.onBase, 0);
  const mean = ySum / nSum;
  const groups = usable.length;
  let between = 0;
  let within = 0;
  let nSquare = 0;
  for (const row of usable) {
    const rate = row.onBase / row.pa;
    between += row.pa * (rate - mean) ** 2;
    within += row.pa * rate * (1 - rate);
    nSquare += row.pa * row.pa;
  }
  const msb = between / (groups - 1);
  const withinDf = nSum - groups;
  if (withinDf <= 0) {
    return PRIOR_MAX;
  }
  const msw = within / withinDf;
  const n0 = (nSum - nSquare / nSum) / (groups - 1);
  const denom = msb + (n0 - 1) * msw;
  if (!(denom > 0)) {
    return PRIOR_MAX;
  }
  const rho = (msb - msw) / denom;
  if (!(rho > 0) || rho >= 1) {
    return rho >= 1 ? PRIOR_MIN : PRIOR_MAX;
  }
  return clamp((1 - rho) / rho);
}

export function shrink(sample: CountPair, mean: number, priorWeight: number): ShrinkEstimate {
  const weight = sample.pa + priorWeight;
  const estimate = weight === 0 ? mean : (sample.onBase + priorWeight * mean) / weight;
  return {
    estimate,
    pa: sample.pa,
    onBase: sample.onBase,
    mean,
    priorWeight,
  };
}

export function fractionTowardMean(priorWeight: number, pa: number): number {
  return priorWeight / (pa + priorWeight);
}

function clamp(weight: number): number {
  if (weight < PRIOR_MIN) {
    return PRIOR_MIN;
  }
  if (weight > PRIOR_MAX) {
    return PRIOR_MAX;
  }
  return weight;
}
