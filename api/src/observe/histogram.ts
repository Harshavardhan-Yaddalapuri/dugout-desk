import type { Clock } from "../clock.js";
import type { MetricRow, MetricsStore } from "./stores.js";
import { nearestRank, routeTemplate } from "./text.js";

export type Sample = {
  route: string;
  ms: number;
  error: boolean;
  at: number;
};

type Point = {
  ms: number;
  error: boolean;
  at: number;
};

type Series = {
  route: string;
  bucket: string;
  points: Point[];
};

const SLOT = Symbol.for("dugout.metrics.samples");
const MINUTE = 60_000;
const WEEK = 7 * 24 * 60 * 60_000;

function seriesMap(): Map<string, Series> {
  const host = globalThis as typeof globalThis & { [SLOT]?: Map<string, Series> };
  const current = host[SLOT];
  if (current instanceof Map) {
    return current;
  }
  const created = new Map<string, Series>();
  host[SLOT] = created;
  return created;
}

let edgesCache: readonly number[] | null = null;

export function latencyBucketEdges(): readonly number[] {
  if (edgesCache) {
    return edgesCache;
  }
  const edges: number[] = [];
  let edge = 1;
  while (edge < 10_000) {
    edges.push(edge);
    edge = Math.max(edge + 1, Math.ceil(edge * 1.05));
  }
  if (edges[edges.length - 1] !== 10_000) {
    edges.push(10_000);
  }
  edgesCache = edges;
  return edges;
}

export function bucketUpper(ms: number): number {
  const edges = latencyBucketEdges();
  const index = edges.findIndex((edge) => ms <= edge);
  const edge = index === -1 ? edges[edges.length - 1] : edges[index];
  if (edge === undefined) {
    throw new Error("latency bucket missing");
  }
  return edge;
}

export function histogramCounts(durations: readonly number[]): number[] {
  const edges = latencyBucketEdges();
  const counts = edges.map(() => 0);
  for (const ms of durations) {
    const index = edges.findIndex((edge) => ms <= edge);
    const bucket = index === -1 ? edges.length - 1 : index;
    counts[bucket] = (counts[bucket] ?? 0) + 1;
  }
  return counts;
}

export function histogramNearestRank(counts: readonly number[], percentile: number): number {
  const edges = latencyBucketEdges();
  const total = counts.reduce((sum, count) => sum + count, 0);
  if (total === 0) {
    throw new Error("nearest rank needs a sample");
  }
  const rank = Math.ceil((percentile / 100) * total);
  let seen = 0;
  for (let index = 0; index < edges.length; index += 1) {
    seen += counts[index] ?? 0;
    if (seen >= rank) {
      const edge = edges[index];
      if (edge === undefined) {
        break;
      }
      return edge;
    }
  }
  const last = edges[edges.length - 1];
  if (last === undefined) {
    throw new Error("nearest rank missed");
  }
  return last;
}

export function histogramSeriesCount(): number {
  return seriesMap().size;
}

export function histogramRoutes(): string[] {
  return [...new Set([...seriesMap().values()].map((series) => series.route))];
}

export function recordSample(sample: Sample): void {
  const route = routeTemplate(sample.route);
  const bucketMs = Math.floor(sample.at / MINUTE) * MINUTE;
  const bucket = new Date(bucketMs).toISOString();
  const key = `${bucket}|${route}`;
  const series = seriesMap().get(key) ?? { route, bucket, points: [] };
  series.points.push({ ms: sample.ms, error: sample.error, at: sample.at });
  seriesMap().set(key, series);
}

export function samplesSince(atMs: number, route?: string): Sample[] {
  const found: Sample[] = [];
  for (const series of seriesMap().values()) {
    if (route !== undefined && series.route !== route) {
      continue;
    }
    for (const point of series.points) {
      if (point.at >= atMs) {
        found.push({ route: series.route, ms: point.ms, error: point.error, at: point.at });
      }
    }
  }
  return found;
}

export function resetSamples(): void {
  seriesMap().clear();
}

export async function flushMetrics(store: MetricsStore, clock: Clock): Promise<void> {
  const now = clock.now().getTime();
  for (const series of seriesMap().values()) {
    const durations = series.points.map((point) => point.ms);
    const row: MetricRow = {
      bucket: series.bucket,
      route: series.route,
      count: series.points.length,
      errorCount: series.points.filter((point) => point.error).length,
      p50: nearestRank(durations, 50),
      p95: nearestRank(durations, 95),
      p99: nearestRank(durations, 99),
      histogram: histogramCounts(durations),
    };
    await store.upsert(row);
  }
  const current = Math.floor(now / MINUTE) * MINUTE;
  for (const [key, series] of seriesMap()) {
    const kept = series.points.filter((point) => point.at >= current);
    if (kept.length === 0) {
      seriesMap().delete(key);
      continue;
    }
    series.points = kept;
  }
  await store.prune(new Date(now - WEEK).toISOString());
}
