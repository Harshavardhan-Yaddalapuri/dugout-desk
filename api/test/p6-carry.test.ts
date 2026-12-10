import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { commitAlerts } from "../src/alerts/commit.js";
import type { AlertSink } from "../src/alerts/sink.js";
import { MemoryAlertSink, PostgresAlertSink } from "../src/alerts/sink.js";
import { createPool } from "../src/db/client.js";
import { migrate } from "../src/db/migrate.js";
import { renderOps } from "../src/observe/dashboard.js";
import {
  flushMetrics,
  histogramCounts,
  histogramNearestRank,
  recordSample,
  resetSamples,
  samplesSince,
} from "../src/observe/histogram.js";
import { SLO_ERROR } from "../src/observe/slo.js";
import {
  captureError,
  MemoryErrorStore,
  MemoryMetricsStore,
  PostgresErrorStore,
} from "../src/observe/stores.js";
import { scrubMessage } from "../src/observe/text.js";
import { evaluateOps } from "../src/observe/tick.js";
import { migrationsDir, repoRoot } from "../src/paths.js";
import { MemoryIngestRunStore } from "../src/refresh/store.js";
import {
  MemoryReportStore,
  ReportLimiter,
  readReportBody,
  submitReport,
} from "../src/reports/report.js";

const databaseUrl =
  process.env.TEST_DATABASE_URL ??
  process.env.DATABASE_URL ??
  "postgresql://dugout:dugout@127.0.0.1:5432/dugout";

const firing = {
  rule: "p6_carry",
  state: "firing" as const,
  at: "2024-06-18T12:00:00.000Z",
  detail: "server error",
};

const resolved = {
  rule: "p6_carry",
  state: "resolved" as const,
  at: "2024-06-18T12:01:00.000Z",
  detail: "no server error",
};

type Posted = { rule: string; state: string; detail: string };

function jsonBody(text: string): ReadableStream<Uint8Array> {
  return new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode(text));
      controller.close();
    },
  });
}

afterEach(() => {
  delete process.env.ALERT_WEBHOOK_URL;
  delete process.env.SITE_ORIGIN;
});

describe("p6 carry webhook delivery", () => {
  it("delivers a refused firing and the later resolve, firing first, on both sinks", async () => {
    const pool = createPool(databaseUrl);
    await migrate(pool, "up", migrationsDir());
    const sinks: AlertSink[] = [new MemoryAlertSink(), new PostgresAlertSink(pool)];
    try {
      for (const sink of sinks) {
        const posted: Posted[] = [];
        const attempts: string[] = [];
        const original = globalThis.fetch;
        globalThis.fetch = (async (_input, init) => {
          const body = JSON.parse(String(init?.body)) as Posted;
          if (body.rule !== firing.rule) {
            return new Response(null, { status: 204 });
          }
          attempts.push(body.state);
          if (attempts.length === 1) {
            throw Object.assign(new Error("connect ECONNREFUSED"), { code: "ECONNREFUSED" });
          }
          posted.push(body);
          return new Response(null, { status: 200 });
        }) as typeof fetch;
        process.env.ALERT_WEBHOOK_URL = "http://127.0.0.1:9/hook";
        try {
          await commitAlerts(sink, [firing]);
          await commitAlerts(sink, [resolved]);
          await commitAlerts(sink, []);
          expect(posted.map((row) => row.state)).toEqual(["firing", "resolved"]);
          expect(attempts.filter((state) => state === "firing").length).toBeLessThanOrEqual(3);
          expect(attempts.filter((state) => state === "resolved").length).toBeLessThanOrEqual(3);
        } finally {
          globalThis.fetch = original;
        }
      }
    } finally {
      await pool.query("DELETE FROM alerts WHERE rule = $1", [firing.rule]);
      await pool.end();
    }
  });

  it("posts one pending firing once when two commits overlap, on both sinks", async () => {
    const pool = createPool(databaseUrl);
    await migrate(pool, "up", migrationsDir());
    const sinks: AlertSink[] = [new MemoryAlertSink(), new PostgresAlertSink(pool)];
    try {
      for (const sink of sinks) {
        const original = globalThis.fetch;
        let posts = 0;
        globalThis.fetch = (async () => {
          throw Object.assign(new Error("connect ECONNREFUSED"), { code: "ECONNREFUSED" });
        }) as typeof fetch;
        process.env.ALERT_WEBHOOK_URL = "http://127.0.0.1:9/hook";
        try {
          await commitAlerts(sink, [firing]);
          globalThis.fetch = (async (_input, init) => {
            const body = JSON.parse(String(init?.body)) as Posted;
            if (body.rule !== firing.rule) {
              return new Response(null, { status: 204 });
            }
            posts += 1;
            return new Response(null, { status: 200 });
          }) as typeof fetch;
          await Promise.all([commitAlerts(sink, []), commitAlerts(sink, [])]);
          expect(posts).toBe(1);
        } finally {
          globalThis.fetch = original;
        }
      }
    } finally {
      await pool.query("DELETE FROM alerts WHERE rule = $1", [firing.rule]);
      await pool.end();
    }
  });
});

describe("server_error ignores client beacons", () => {
  it("stays resolved for a client beacon and fires for a thrown server error", async () => {
    const now = Date.parse("2099-01-15T12:00:00.000Z");
    const clock = { now: () => new Date(now) };
    const runs = new MemoryIngestRunStore();
    const metrics = new MemoryMetricsStore();
    await runs.start({
      source: "schedule",
      startedAt: new Date(now).toISOString(),
      date: "2024-06-17",
    });
    const started = await runs.latest();
    if (started) {
      await runs.finish({
        id: started.id,
        finishedAt: new Date(now).toISOString(),
        status: "ok",
        rows: 1,
        errorClass: null,
      });
    }
    const pool = createPool(databaseUrl);
    await migrate(pool, "up", migrationsDir());
    const stores = [new MemoryErrorStore(), new PostgresErrorStore(pool)];
    try {
      for (const errors of stores) {
        const alerts = new MemoryAlertSink();
        await captureError(errors, {
          error: new Error("client boom admin@localhost"),
          route: "/board",
          requestId: "p6-iso-client",
          at: new Date(now).toISOString(),
          release: "dev",
          source: "client",
        });
        const quiet = await evaluateOps({ clock, errors, metrics, runs, alerts });
        expect(quiet.find((signal) => signal.rule === SLO_ERROR)?.firing).toBe(false);
        expect(await alerts.openRules()).not.toContain(SLO_ERROR);
        await captureError(errors, {
          error: new Error("deliberate failure"),
          route: "/api/boom",
          requestId: "p6-iso-server",
          at: new Date(now).toISOString(),
          release: "dev",
          source: "server",
        });
        const fired = await evaluateOps({ clock, errors, metrics, runs, alerts });
        expect(fired.find((signal) => signal.rule === SLO_ERROR)?.firing).toBe(true);
        expect(await alerts.openRules()).toContain(SLO_ERROR);
      }
    } finally {
      await pool.query("DELETE FROM errors WHERE request_id IN ('p6-iso-client', 'p6-iso-server')");
      await pool.end();
    }
  });
});

describe("bounded latency buffer", () => {
  it("keeps the same p95 after 100000 samples in one series", async () => {
    resetSamples();
    const start = Date.parse("2024-06-18T12:00:00.000Z");
    const durations: number[] = [];
    for (let index = 0; index < 100_000; index += 1) {
      const ms = (index % 400) + 1;
      durations.push(ms);
      recordSample({ route: "/board", ms, error: false, at: start });
    }
    expect(samplesSince(start, "/board").length).toBeLessThan(200);
    const store = new MemoryMetricsStore();
    await flushMetrics(store, { now: () => new Date(start + 1_000) });
    const row = (await store.since("2024-06-18T00:00:00.000Z"))[0];
    expect(row?.p95).toBe(histogramNearestRank(histogramCounts(durations), 95));
  });
});

describe("redaction and origin", () => {
  it("redacts localhost and zero-width addresses and caps the error class", async () => {
    const split = `ad\u200Bmin@ex\u200Bample.com`;
    expect(scrubMessage(`ping admin@localhost and ${split} pitch 12`)).toBe(
      "ping [redacted] and [redacted] pitch #",
    );
    expect(scrubMessage("ping admin@localhost and user@example.com")).not.toContain("@");
    const bad = await captureError(new MemoryErrorStore(), {
      error: Object.assign(new Error(`admin@localhost ${split}`), {
        name: "Not A Class",
        code: "42P01",
      }),
      route: "/ops",
      requestId: "redact-1",
      at: "2024-06-18T12:00:00.000Z",
      release: "dev",
    });
    expect(bad.errorClass).toBe("pg_42P01");
    const named = await captureError(new MemoryErrorStore(), {
      error: Object.assign(new Error("admin@localhost"), { name: "Not A Class" }),
      route: "/ops",
      requestId: "redact-2",
      at: "2024-06-18T12:00:00.000Z",
      release: "dev",
    });
    expect(named.errorClass).toBe("Error");
    const html = renderOps({
      errors: [bad, named],
      metrics: [],
      ingest: [],
      signals: [{ rule: "board_latency", firing: false, detail: "no-data" }],
      alerts: [],
    });
    expect(html).not.toContain("admin@localhost");
    expect(html).not.toContain("example.com");
    expect(html).toContain("<td>board_latency</td><td>no-data</td>");
    expect(html).not.toContain("<td>ok</td>");
    const stored = await submitReport({
      body: { cellPath: "2024-06-18/1/pitches3d", note: "see admin@localhost" },
      clientKey: "anon",
      now: new Date("2024-06-18T12:00:00.000Z"),
      store: new MemoryReportStore(),
      lookup: async () => "10",
      limiter: new ReportLimiter(),
    });
    expect(stored.report?.note).toBe("see [redacted]");
    expect(stored.report?.note).not.toContain("@");
  });

  it("accepts either scheme for the Host header when SITE_ORIGIN is unset", async () => {
    delete process.env.SITE_ORIGIN;
    const accepted = await readReportBody({
      url: "http://127.0.0.1:3000/api/report",
      headers: new Headers({
        "content-type": "application/json",
        origin: "https://127.0.0.1:3000",
        host: "127.0.0.1:3000",
        "x-forwarded-proto": "https",
      }),
      body: jsonBody("{}"),
    });
    expect(accepted.ok).toBe(true);
    const spoof = await readReportBody({
      url: "http://127.0.0.1:3000/api/report",
      headers: new Headers({
        "content-type": "application/json",
        origin: "https://evil.example",
        host: "127.0.0.1:3000",
        "x-forwarded-proto": "https",
      }),
      body: jsonBody("{}"),
    });
    expect(spoof).toEqual({ ok: false, status: 403, error: "origin" });
    process.env.SITE_ORIGIN = "http://127.0.0.1:3000";
    const exact = await readReportBody({
      url: "http://127.0.0.1:3000/api/report",
      headers: new Headers({
        "content-type": "application/json",
        origin: "https://127.0.0.1:3000",
        host: "127.0.0.1:3000",
      }),
      body: jsonBody("{}"),
    });
    expect(exact).toEqual({ ok: false, status: 403, error: "origin" });
  });
});

describe("p6 carry docs", () => {
  it("matches the histogram, the host check, and the stored note", () => {
    const hld = readFileSync(`${repoRoot()}/docs/hld.md`, "utf8");
    const readme = readFileSync(`${repoRoot()}/README.md`, "utf8");
    expect(hld).not.toContain("max stored p95");
    expect(hld).toContain("its scheme is http or https");
    expect(readme).toContain("`note` and `message` are capped free text");
    expect(readme).not.toContain("free-text payload");
  });
});
