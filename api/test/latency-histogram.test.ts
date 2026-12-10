import { describe, expect, it } from "vitest";
import {
  bucketUpper,
  flushMetrics,
  histogramRoutes,
  histogramSeriesCount,
  latencyBucketEdges,
  recordSample,
  resetSamples,
} from "../src/observe/histogram.js";
import { latencySignal } from "../src/observe/slo.js";
import { MemoryMetricsStore } from "../src/observe/stores.js";
import { ROUTE_TEMPLATES, routeTemplate } from "../src/observe/text.js";

const START = Date.parse("2024-06-18T12:00:00.000Z");

describe("window latency histogram", () => {
  it("keeps the 10 ms bucket when 20 slow samples sit in another minute", async () => {
    resetSamples();
    for (let index = 0; index < 1000; index += 1) {
      recordSample({ route: "/board", ms: 10, error: false, at: START });
    }
    for (let index = 0; index < 20; index += 1) {
      recordSample({ route: "/board", ms: 500, error: false, at: START + 60_000 });
    }
    const store = new MemoryMetricsStore();
    const now = START + 90_000;
    await flushMetrics(store, { now: () => new Date(now) });
    const rows = await store.since("2024-06-18T00:00:00.000Z");
    const slow = rows.find((row) => row.count === 20);
    expect(slow?.p95).toBe(bucketUpper(500));
    expect(latencySignal(rows, now).firing).toBe(false);
  });

  it("fires when the merged window is actually slow", async () => {
    resetSamples();
    for (let index = 0; index < 40; index += 1) {
      recordSample({ route: "/board", ms: 500, error: false, at: START });
    }
    const store = new MemoryMetricsStore();
    const now = START + 30_000;
    await flushMetrics(store, { now: () => new Date(now) });
    const signal = latencySignal(await store.since("2024-06-18T00:00:00.000Z"), now);
    expect(signal.firing).toBe(true);
    expect(bucketUpper(500)).toBeGreaterThanOrEqual(150);
  });

  it("reports 150 ms as the 155 ms bucket edge", () => {
    // 1 ms, then next = max(edge + 1, ceil(edge * 1.05)), through 10 s.
    // 147 * 1.05 = 154.35, so the next edge is 155. 150 falls in that bucket.
    expect(latencyBucketEdges()[0]).toBe(1);
    expect(latencyBucketEdges().at(-1)).toBe(10_000);
    expect(bucketUpper(147)).toBe(147);
    expect(bucketUpper(150)).toBe(155);
    expect(bucketUpper(155)).toBe(155);
  });
});

describe("histogram memory", () => {
  it("collapses unknown paths onto one series", () => {
    resetSamples();
    const at = START;
    for (let index = 0; index < 800; index += 1) {
      recordSample({
        route: routeTemplate(`/flood/${index}?q=secret-${index}`),
        ms: 5,
        error: false,
        at,
      });
    }
    expect(histogramSeriesCount()).toBe(1);
    expect(histogramRoutes()).toEqual(["other"]);
    expect(histogramSeriesCount()).toBeLessThanOrEqual(ROUTE_TEMPLATES.length + 1);
  });
});
