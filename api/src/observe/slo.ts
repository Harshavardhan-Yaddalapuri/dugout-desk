import type { AlertSignal } from "../alerts/evaluate.js";
import { histogramNearestRank, latencyBucketEdges } from "./histogram.js";
import type { MetricRow } from "./stores.js";

export const SLO_AVAILABILITY = "availability";
export const SLO_FRESHNESS = "board_freshness";
export const SLO_LATENCY = "board_latency";
export const SLO_STALLED = "ingest_stalled";
export const SLO_ERROR = "server_error";

const HOUR = 3_600_000;
const STALE = 36 * HOUR;
const STALL = 15 * 60_000;
const LATENCY_WINDOW = 15 * 60_000;
const MIN_REQUESTS = 20;

export function availabilitySignal(rows: readonly MetricRow[], nowMs: number): AlertSignal {
  const cutoff = new Date(nowMs - HOUR).toISOString();
  const window = rows.filter((row) => row.bucket >= cutoff);
  const total = window.reduce((sum, row) => sum + row.count, 0);
  const errors = window.reduce((sum, row) => sum + row.errorCount, 0);
  if (total < MIN_REQUESTS) {
    return { rule: SLO_AVAILABILITY, firing: false, detail: "no-data" };
  }
  const good = (total - errors) / total;
  return {
    rule: SLO_AVAILABILITY,
    firing: good < 0.995,
    detail: good < 0.995 ? "availability below 99.5 percent" : "availability ok",
  };
}

export function freshnessSignal(input: { nowMs: number; lastOkAt: string | null }): AlertSignal {
  const stale = input.lastOkAt === null || input.nowMs - Date.parse(input.lastOkAt) > STALE;
  return {
    rule: SLO_FRESHNESS,
    firing: stale,
    detail: stale ? "board refresh older than 36 hours" : "board refresh ok",
  };
}

export function stalledSignal(input: {
  nowMs: number;
  runningStartedAt: string | null;
}): AlertSignal {
  const stalled =
    input.runningStartedAt !== null && input.nowMs - Date.parse(input.runningStartedAt) > STALL;
  return {
    rule: SLO_STALLED,
    firing: stalled,
    detail: stalled ? "ingest running longer than 15 minutes" : "ingest not stalled",
  };
}

export function latencySignal(rows: readonly MetricRow[], nowMs: number): AlertSignal {
  const cutoff = new Date(nowMs - LATENCY_WINDOW).toISOString();
  const window = rows.filter((row) => row.route === "/board" && row.bucket >= cutoff);
  const merged = latencyBucketEdges().map(() => 0);
  for (const row of window) {
    row.histogram.forEach((count, index) => {
      if (index < merged.length) {
        const current = merged[index] ?? 0;
        merged[index] = current + count;
      }
    });
  }
  const total = merged.reduce((sum, count) => sum + count, 0);
  if (total < MIN_REQUESTS) {
    return { rule: SLO_LATENCY, firing: false, detail: "no-data" };
  }
  const p95 = histogramNearestRank(merged, 95);
  return {
    rule: SLO_LATENCY,
    firing: p95 >= 150,
    detail: p95 >= 150 ? "board p95 at or above 150 ms" : "board p95 ok",
  };
}

export function sloStateLabel(signal: AlertSignal): "firing" | "ok" | "no-data" {
  if (signal.firing) {
    return "firing";
  }
  if (signal.detail === "no-data") {
    return "no-data";
  }
  return "ok";
}

export function errorSignal(recentErrors: number): AlertSignal {
  return {
    rule: SLO_ERROR,
    firing: recentErrors > 0,
    detail: recentErrors > 0 ? "server error" : "no server error",
  };
}
