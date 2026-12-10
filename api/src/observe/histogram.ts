import type { Clock } from "../clock.js";
import type { MetricRow, MetricsStore } from "./stores.js";
import { routeTemplate } from "./text.js";

export type Sample = {
  route: string;
  ms: number;
  error: boolean;
  at: number;
};

type Series = {
  route: string;
  bucket: string;
  counts: number[];
  errorCount: number;
  total: number;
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
  const edges = latencyBucketEdges();
  const series = seriesMap().get(key) ?? {
    route,
    bucket,
    counts: edges.map(() => 0),
    errorCount: 0,
    total: 0,
  };
  const index = edges.findIndex((edge) => sample.ms <= edge);
  const slot = index === -1 ? edges.length - 1 : index;
  series.counts[slot] = (series.counts[slot] ?? 0) + 1;
  series.total += 1;
  if (sample.error) {
    series.errorCount += 1;
  }
  seriesMap().set(key, series);
}

export function samplesSince(atMs: number, route?: string): Sample[] {
  const found: Sample[] = [];
  const edges = latencyBucketEdges();
  for (const series of seriesMap().values()) {
    if (route !== undefined && series.route !== route) {
      continue;
    }
    const bucketMs = Date.parse(series.bucket);
    if (bucketMs + MINUTE <= atMs) {
      continue;
    }
    for (let index = 0; index < series.counts.length; index += 1) {
      if ((series.counts[index] ?? 0) === 0) {
        continue;
      }
      const edge = edges[index];
      if (edge === undefined) {
        continue;
      }
      found.push({ route: series.route, ms: edge, error: false, at: bucketMs });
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
    if (series.total === 0) {
      continue;
    }
    const row: MetricRow = {
      bucket: series.bucket,
      route: series.route,
      count: series.total,
      errorCount: series.errorCount,
      p50: histogramNearestRank(series.counts, 50),
      p95: histogramNearestRank(series.counts, 95),
      p99: histogramNearestRank(series.counts, 99),
      histogram: [...series.counts],
    };
    await store.upsert(row);
  }
  const current = new Date(Math.floor(now / MINUTE) * MINUTE).toISOString();
  for (const [key, series] of seriesMap()) {
    if (series.bucket < current) {
      seriesMap().delete(key);
    }
  }
  await store.prune(new Date(now - WEEK).toISOString());
}
