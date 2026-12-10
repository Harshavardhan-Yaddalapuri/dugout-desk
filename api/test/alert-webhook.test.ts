import http from "node:http";
import { afterEach, describe, expect, it } from "vitest";
import { MemoryAlertSink } from "../src/alerts/sink.js";
import { resetSamples } from "../src/observe/histogram.js";
import { captureError, MemoryErrorStore, MemoryMetricsStore } from "../src/observe/stores.js";
import { evaluateOps } from "../src/observe/tick.js";
import { runNightly } from "../src/refresh/nightly.js";
import { MemoryIngestRunStore } from "../src/refresh/store.js";

const posts: { rule: string; state: string }[] = [];
let server: http.Server;
let url = "";

async function listen() {
  posts.length = 0;
  server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => {
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8")) as {
        rule: string;
        state: string;
      };
      posts.push(body);
      res.writeHead(204);
      res.end();
    });
  });
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve());
  });
  const address = server.address();
  if (!address || typeof address === "string") {
    throw new Error("stub port missing");
  }
  url = `http://127.0.0.1:${address.port}/hook`;
}

afterEach(async () => {
  delete process.env.ALERT_WEBHOOK_URL;
  if (server) {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
});

describe("alert webhook wiring", () => {
  it("posts each transition once from evaluateOps and nightly", async () => {
    await listen();
    const original = globalThis.fetch;
    globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
      const target =
        typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      return new Promise((resolve, reject) => {
        const req = http.request(target, { method: "POST" }, (res) => {
          res.resume();
          res.on("end", () => resolve(new Response(null, { status: res.statusCode ?? 500 })));
        });
        req.on("error", reject);
        req.setHeader("content-type", "application/json");
        req.end(typeof init?.body === "string" ? init.body : "");
      });
    }) as typeof fetch;
    try {
      resetSamples();
      let now = Date.parse("2024-06-18T12:00:00.000Z");
      const clock = { now: () => new Date(now) };
      const errors = new MemoryErrorStore();
      const metrics = new MemoryMetricsStore();
      const runs = new MemoryIngestRunStore();
      const alerts = new MemoryAlertSink();
      await runs.start({
        source: "schedule",
        startedAt: new Date(now).toISOString(),
        date: "2024-06-17",
      });
      const started = (await runs.latest())?.id ?? 0;
      await runs.finish({
        id: started,
        finishedAt: new Date(now).toISOString(),
        status: "ok",
        rows: 1,
        errorClass: null,
      });
      process.env.ALERT_WEBHOOK_URL = url;
      await captureError(errors, {
        error: new Error("deliberate"),
        route: "/api/boom",
        requestId: "err-1",
        at: new Date(now).toISOString(),
        release: "dev",
      });
      await evaluateOps({ clock, errors, metrics, runs, alerts });
      expect(
        posts.filter((post) => post.rule === "server_error" && post.state === "firing"),
      ).toHaveLength(1);
      await evaluateOps({ clock, errors, metrics, runs, alerts });
      expect(posts.filter((post) => post.rule === "server_error")).toHaveLength(1);
      now += 61_000;
      await evaluateOps({ clock, errors, metrics, runs, alerts });
      expect(
        posts.filter((post) => post.rule === "server_error" && post.state === "resolved"),
      ).toHaveLength(1);
      delete process.env.ALERT_WEBHOOK_URL;
      const before = posts.length;
      await runNightly({
        clock,
        runs,
        alerts,
        source: {
          async run() {
            throw new Error("forced");
          },
        },
      });
      expect(posts.length).toBe(before);
      process.env.ALERT_WEBHOOK_URL = url;
      await runNightly({
        clock,
        runs: new MemoryIngestRunStore(),
        alerts: new MemoryAlertSink(),
        source: {
          async run() {
            throw new Error("forced");
          },
        },
      });
      expect(
        posts.filter((post) => post.rule === "refresh_failed" && post.state === "firing"),
      ).toHaveLength(1);
    } finally {
      globalThis.fetch = original;
    }
  });
});
