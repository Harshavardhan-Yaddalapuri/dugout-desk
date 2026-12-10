const FASTBALLS = ["FF", "SI", "FC"] as const;

export type PitchSample = {
  pitchType: string | null;
  velocity: number | null;
  isPitch: boolean;
};

export type StuffOuting = {
  date: string;
  season: number;
  pitches: readonly PitchSample[];
};

export type StuffTrend = {
  velocities: number[];
  delta: number | null;
  read: string;
};

export function primaryPitchType(pitches: readonly { pitchType: string | null }[]): string | null {
  const counts = new Map<string, number>();
  for (const pitch of pitches) {
    if (pitch.pitchType === null) {
      continue;
    }
    counts.set(pitch.pitchType, (counts.get(pitch.pitchType) ?? 0) + 1);
  }
  const fastball = mostThrown(
    [...counts.entries()].filter(([type]) => FASTBALLS.some((code) => code === type)),
  );
  if (fastball !== null) {
    return fastball;
  }
  return mostThrown([...counts.entries()]);
}

export function outingVelocity(pitches: readonly PitchSample[], primary: string): number | null {
  const speeds = pitches
    .filter((pitch) => pitch.isPitch && pitch.pitchType === primary && pitch.velocity !== null)
    .map((pitch) => pitch.velocity as number);
  if (speeds.length === 0) {
    return null;
  }
  return speeds.reduce((sum, speed) => sum + speed, 0) / speeds.length;
}

export function stuffTrend(outings: readonly number[], baseline: number | null): StuffTrend {
  const velocities = outings.slice(-5);
  if (velocities.length < 2 || baseline === null) {
    return { velocities, delta: null, read: "not enough outings" };
  }
  const last = velocities[velocities.length - 1] ?? 0;
  const previous = velocities[velocities.length - 2] ?? 0;
  const delta = (last + previous) / 2 - baseline;
  if (Math.abs(delta) < 0.5) {
    return { velocities, delta, read: "steady" };
  }
  const direction = delta < 0 ? "down" : "up";
  return {
    velocities,
    delta,
    read: `${direction} ${Math.abs(delta).toFixed(1)} mph over last two outings`,
  };
}

export function stuffLine(
  outings: readonly StuffOuting[],
  asOf: { date: string; season: number },
): string {
  const prior = outings.filter((outing) => outing.date < asOf.date).sort(byDate);
  const pitches = prior.flatMap((outing) => outing.pitches);
  const primary = primaryPitchType(pitches);
  if (primary === null) {
    return "not enough outings";
  }
  const measured = prior.flatMap((outing) => {
    const velocity = outingVelocity(outing.pitches, primary);
    return velocity === null ? [] : [{ season: outing.season, velocity }];
  });
  const seasonSpeeds = measured
    .filter((outing) => outing.season === asOf.season)
    .map((outing) => outing.velocity);
  const baseline =
    seasonSpeeds.length === 0
      ? null
      : seasonSpeeds.reduce((sum, speed) => sum + speed, 0) / seasonSpeeds.length;
  const trend = stuffTrend(
    measured.map((outing) => outing.velocity),
    baseline,
  );
  if (trend.velocities.length === 0) {
    return trend.read;
  }
  const numbers = trend.velocities.map((speed) => speed.toFixed(1)).join(" ");
  return `${numbers} ${trend.read}`;
}

function byDate(left: StuffOuting, right: StuffOuting): number {
  if (left.date < right.date) {
    return -1;
  }
  if (left.date > right.date) {
    return 1;
  }
  return 0;
}

function mostThrown(rows: readonly (readonly [string, number])[]): string | null {
  let best: { type: string; count: number } | null = null;
  for (const [type, count] of rows) {
    if (best === null || count > best.count || (count === best.count && type < best.type)) {
      best = { type, count };
    }
  }
  return best?.type ?? null;
}
