import { describe, expect, it } from "vitest";
import { MemoryAlertSink } from "../src/alerts/sink.js";
import { logRequest, prefixSql, requestContext } from "../src/observe/context.js";
import { renderOps } from "../src/observe/dashboard.js";
import { recordSample, resetSamples } from "../src/observe/histogram.js";
import { SLO_ERROR, SLO_STALLED } from "../src/observe/slo.js";
import { captureError, MemoryErrorStore, MemoryMetricsStore } from "../src/observe/stores.js";
import { nearestRank, routeTemplate, scrubMessage } from "../src/observe/text.js";
import { evaluateOps } from "../src/observe/tick.js";
import { MemoryIngestRunStore } from "../src/refresh/store.js";

describe("nearest rank", () => {
  it("matches the hand-worked ranks", () => {
    const ten = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
    expect(nearestRank(ten, 50)).toBe(5);
    expect(nearestRank(ten, 95)).toBe(10);
    expect(nearestRank(ten, 99)).toBe(10);
    expect(nearestRank([40, 10, 30, 20], 50)).toBe(20);
    expect(nearestRank([40, 10, 30, 20], 95)).toBe(40);
  });
});

describe("scrub and request id", () => {
  it("drops emails and digits and keeps the route template", () => {
    expect(scrubMessage("deliberate failure user@example.com pitch 123")).toBe(
      "deliberate failure [redacted] pitch #",
    );
    expect(routeTemplate("/game/618?x=1")).toBe("/game/:gamePk");
    expect(routeTemplate("/board?date=2024-06-18")).toBe("/board");
  });
});

describe("request log and sql", () => {
  it("puts the board request id in the log line and the sql text", () => {
    const lines: string[] = [];
    const original = console.log;
    console.log = (line?: unknown) => {
      lines.push(String(line));
    };
    try {
      logRequest({
        msg: "request",
        requestId: "board-1",
        route: "/board",
        ms: 12,
        status: 200,
        at: "2024-06-18T12:00:00.000Z",
      });
    } finally {
      console.log = original;
    }
    const logged = JSON.parse(lines[0] ?? "{}") as { request_id?: string; route?: string };
    expect(logged.request_id).toBe("board-1");
    expect(logged.route).toBe("/board");
    expect(lines[0]).not.toContain("date=");
    let sql = "";
    requestContext.run({ requestId: "board-1" }, () => {
      sql = prefixSql("select 1");
    });
    expect(sql).toBe("/* rid=board-1 */ select 1");
  });
});

describe("ops tick", () => {
  it("shows a thrown error and a stalled ingest within a minute", async () => {
    resetSamples();
    let now = Date.parse("2024-06-18T12:00:00.000Z");
    const clock = { now: () => new Date(now) };
    const errors = new MemoryErrorStore();
    const metrics = new MemoryMetricsStore();
    const runs = new MemoryIngestRunStore();
    const alerts = new MemoryAlertSink();
    await runs.start({
      source: "schedule",
      startedAt: new Date(now - 16 * 60_000).toISOString(),
      date: "2024-06-17",
    });
    await captureError(errors, {
      error: new Error("deliberate failure user@example.com pitch 123"),
      route: "/api/boom",
      requestId: "err-1",
      at: new Date(now).toISOString(),
      release: "dev",
    });
    for (let index = 0; index < 20; index += 1) {
      recordSample({ route: "/board", ms: 10 + index, error: false, at: now });
    }
    now += 30_000;
    const signals = await evaluateOps({ clock, errors, metrics, runs, alerts });
    expect(now - Date.parse("2024-06-18T12:00:00.000Z")).toBeLessThanOrEqual(60_000);
    expect(signals.find((signal) => signal.rule === SLO_ERROR)?.firing).toBe(true);
    expect(signals.find((signal) => signal.rule === SLO_STALLED)?.firing).toBe(true);
    expect(await alerts.openRules()).toEqual(expect.arrayContaining([SLO_ERROR, SLO_STALLED]));
    const again = await evaluateOps({ clock, errors, metrics, runs, alerts });
    expect(again.find((signal) => signal.rule === SLO_ERROR)?.firing).toBe(true);
    expect(
      (await alerts.list()).filter((row) => row.rule === SLO_ERROR && row.state === "firing"),
    ).toHaveLength(1);
    const html = renderOps({
      errors: await errors.since("2024-06-18T00:00:00.000Z"),
      metrics: await metrics.since("2024-06-18T00:00:00.000Z"),
      ingest: [],
      signals,
      alerts: await alerts.list(),
    });
    expect(html).toContain("/api/boom");
    expect(html).toContain("[redacted]");
    expect(html).not.toContain("user@example.com");
    expect(html).not.toContain("123");
    expect(html).toContain("ingest_stalled");
  });
});
