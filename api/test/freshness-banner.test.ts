import http from "node:http";
import { describe, expect, it } from "vitest";
import { evaluateAlerts } from "../src/alerts/evaluate.js";
import { MemoryAlertSink, postAlerts } from "../src/alerts/sink.js";
import { REFRESH_FAILED, runNightly, yesterdayEt } from "../src/refresh/nightly.js";
import { MemoryIngestRunStore } from "../src/refresh/store.js";
import { formatEt, refreshBanner } from "../src/rules/freshness.js";

describe("refresh banner", () => {
  it("stays quiet until the last ok run is past 36 hours", () => {
    const lastOkAt = "2024-06-18T15:00:00.000Z";
    expect(
      refreshBanner({
        now: "2024-06-20T03:00:00.000Z",
        lastOkAt,
        latestFailed: false,
      }),
    ).toBeNull();
    expect(
      refreshBanner({
        now: "2024-06-20T03:00:00.001Z",
        lastOkAt,
        latestFailed: false,
      }),
    ).toBe("data may be stale");
  });

  it("names the last ok refresh in Eastern Time when the latest run failed", () => {
    expect(formatEt("2024-06-18T15:00:00.000Z")).toBe("2024-06-18 11:00 ET");
    expect(
      refreshBanner({
        now: "2024-06-20T15:00:00.000Z",
        lastOkAt: "2024-06-18T15:00:00.000Z",
        latestFailed: true,
      }),
    ).toBe("data last refreshed 2024-06-18 11:00 ET, refresh failing");
  });
});

describe("nightly refresh", () => {
  it("uses yesterday in Eastern Time", () => {
    expect(yesterdayEt(new Date("2024-06-18T15:00:00.000Z"))).toBe("2024-06-17");
    expect(yesterdayEt(new Date("2024-06-18T03:00:00.000Z"))).toBe("2024-06-16");
  });

  it("records a failed run, fires one alert, and resolves it on recovery", async () => {
    const runs = new MemoryIngestRunStore();
    const alerts = new MemoryAlertSink();
    const clock = { now: () => new Date("2024-06-18T16:00:00.000Z") };
    const failed = await runNightly({
      clock,
      runs,
      alerts,
      webhookUrl: null,
      source: {
        async run() {
          throw new Error("forced");
        },
      },
    });
    expect(failed.status).toBe("failed");
    expect(failed.date).toBe("2024-06-17");
    const row = await runs.latest();
    expect(row?.status).toBe("failed");
    expect(row?.errorClass).toBe("Error");
    expect(row?.source).toBe("schedule");
    expect(alerts.rows).toHaveLength(1);
    expect(alerts.rows[0]?.rule).toBe(REFRESH_FAILED);
    expect(alerts.rows[0]?.state).toBe("firing");
    const again = await runNightly({
      clock,
      runs,
      alerts,
      webhookUrl: null,
      source: {
        async run() {
          throw new Error("forced");
        },
      },
    });
    expect(again.status).toBe("failed");
    expect(alerts.rows.filter((item) => item.state === "firing")).toHaveLength(1);
    const recovered = await runNightly({
      clock,
      runs,
      alerts,
      webhookUrl: null,
      source: {
        async run() {
          return { rows: 2 };
        },
      },
    });
    expect(recovered.status).toBe("ok");
    expect(alerts.rows.filter((item) => item.state === "firing")).toHaveLength(0);
    expect(alerts.rows.some((item) => item.state === "resolved")).toBe(true);
    expect((await runs.lastOk())?.rows).toBe(2);
  });
});

describe("evaluateAlerts", () => {
  it("writes nothing when the rule is already firing", () => {
    expect(
      evaluateAlerts(
        "2024-06-18T00:00:00.000Z",
        [{ rule: REFRESH_FAILED, firing: true, detail: "refresh failed" }],
        [REFRESH_FAILED],
      ),
    ).toEqual([]);
  });
});

describe("alert webhook", () => {
  it("posts the transition to a local stub and nowhere else", async () => {
    const seen: unknown[] = [];
    const server = http.createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on("data", (chunk: Buffer) => chunks.push(chunk));
      req.on("end", () => {
        seen.push(JSON.parse(Buffer.concat(chunks).toString("utf8")));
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
    try {
      await postAlerts(
        `http://127.0.0.1:${address.port}/hook`,
        [
          {
            rule: REFRESH_FAILED,
            state: "firing",
            at: "2024-06-18T16:00:00.000Z",
            detail: "refresh failed",
          },
        ],
        (input, init) =>
          new Promise((resolve, reject) => {
            const url =
              typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
            const req = http.request(url, { method: "POST" }, (res) => {
              res.resume();
              res.on("end", () => {
                resolve(new Response(null, { status: res.statusCode ?? 500 }));
              });
            });
            req.on("error", reject);
            req.setHeader("content-type", "application/json");
            req.end(typeof init?.body === "string" ? init.body : "");
          }),
      );
    } finally {
      await new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      });
    }
    expect(seen).toEqual([
      {
        rule: REFRESH_FAILED,
        state: "firing",
        at: "2024-06-18T16:00:00.000Z",
        detail: "refresh failed",
      },
    ]);
  });
});
