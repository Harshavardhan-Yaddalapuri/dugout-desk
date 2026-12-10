import type { Clock } from "../clock.js";
import type { MetricRow, MetricsStore } from "./stores.js";
import { nearestRank } from "./text.js";

export type Sample = {
  route: string;
  ms: number;
  error: boolean;
  at: number;
};

const SLOT = Symbol.for("dugout.metrics.samples");

function samples(): Sample[] {
  const host = globalThis as typeof globalThis & { [SLOT]?: Sample[] };
  if (!host[SLOT]) {
    host[SLOT] = [];
  }
  return host[SLOT];
}

export function recordSample(sample: Sample): void {
  samples().push(sample);
}

export function samplesSince(atMs: number, route?: string): Sample[] {
  return samples().filter(
    (sample) => sample.at >= atMs && (route === undefined || sample.route === route),
  );
}

export function resetSamples(): void {
  samples().splice(0, samples().length);
}

const MINUTE = 60_000;
const WEEK = 7 * 24 * 60 * 60_000;

export async function flushMetrics(store: MetricsStore, clock: Clock): Promise<void> {
  const now = clock.now().getTime();
  const groups = new Map<string, Sample[]>();
  for (const sample of samples()) {
    const bucketMs = Math.floor(sample.at / MINUTE) * MINUTE;
    const bucket = new Date(bucketMs).toISOString();
    const key = `${bucket}|${sample.route}`;
    const list = groups.get(key) ?? [];
    list.push(sample);
    groups.set(key, list);
  }
  for (const [key, list] of groups) {
    const split = key.indexOf("|");
    const bucket = key.slice(0, split);
    const route = key.slice(split + 1);
    const durations = list.map((sample) => sample.ms);
    const row: MetricRow = {
      bucket,
      route,
      count: list.length,
      errorCount: list.filter((sample) => sample.error).length,
      p50: nearestRank(durations, 50),
      p95: nearestRank(durations, 95),
      p99: nearestRank(durations, 99),
    };
    await store.upsert(row);
  }
  const current = Math.floor(now / MINUTE) * MINUTE;
  const kept = samples().filter((sample) => sample.at >= current);
  samples().splice(0, samples().length, ...kept);
  await store.prune(new Date(now - WEEK).toISOString());
}
