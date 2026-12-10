import { readFileSync } from "node:fs";
import http from "node:http";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { commitAlerts } from "../src/alerts/commit.js";
import { type AlertSink, MemoryAlertSink, PostgresAlertSink } from "../src/alerts/sink.js";
import { createPool, mapDatabaseError } from "../src/db/client.js";
import { migrate } from "../src/db/migrate.js";
import { hookRequests } from "../src/observe/boot.js";
import { renderOps } from "../src/observe/dashboard.js";
import { redactAddresses } from "../src/observe/text.js";
import { migrationsDir, repoRoot } from "../src/paths.js";
import { runNightly } from "../src/refresh/nightly.js";
import { MemoryIngestRunStore } from "../src/refresh/store.js";
import type { StatsRepository } from "../src/repository/stats.js";
import { buildHttpServer } from "../src/server.js";

const databaseUrl =
  process.env.TEST_DATABASE_URL ??
  process.env.DATABASE_URL ??
  "postgresql://dugout:dugout@127.0.0.1:5432/dugout";

type Posted = { rule: string; state: string };

type OrderedSink = AlertSink & {
  listAbandoned(): Promise<{ rule: string; state: string; attempts: number }[]>;
};

const firing = {
  rule: "p7_fix_order",
  state: "firing" as const,
  at: "2024-06-18T12:00:00.000Z",
  detail: "server error",
};

const resolved = {
  rule: "p7_fix_order",
  state: "resolved" as const,
  at: "2024-06-18T12:01:00.000Z",
  detail: "recovered",
};

function installFetch(decide: (body: Posted) => Response | Promise<Response>): () => void {
  const original = globalThis.fetch;
  globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body)) as Posted;
    return decide(body);
  }) as typeof fetch;
  return () => {
    globalThis.fetch = original;
  };
}

async function listen(server: http.Server): Promise<number> {
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      resolve(typeof address === "object" && address ? address.port : 0);
    });
  });
}

function request(
  port: number,
  path: string,
  options?: { method?: string; body?: string; headers?: Record<string, string> },
): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: "127.0.0.1",
        port,
        path,
        method: options?.method ?? "GET",
        headers: options?.headers,
      },
      (response) => {
        const chunks: Buffer[] = [];
        response.on("data", (chunk: Buffer) => chunks.push(chunk));
        response.on("end", () => {
          resolve({
            status: response.statusCode ?? 0,
            body: Buffer.concat(chunks).toString("utf8"),
          });
        });
      },
    );
    req.on("error", reject);
    req.end(options?.body);
  });
}

describe("alert delivery order", () => {
  let pool: pg.Pool;

  beforeAll(async () => {
    pool = createPool(databaseUrl);
    await migrate(pool, "up", migrationsDir());
    await pool.query("DELETE FROM alerts WHERE rule LIKE 'p7_fix%'");
  });

  afterAll(async () => {
    await pool.query("DELETE FROM alerts WHERE rule LIKE 'p7_fix%'");
    await pool.end();
  });

  async function both(run: (sink: OrderedSink) => Promise<void>): Promise<void> {
    const sinks: OrderedSink[] = [
      new MemoryAlertSink() as unknown as OrderedSink,
      new PostgresAlertSink(pool) as unknown as OrderedSink,
    ];
    for (const sink of sinks) {
      await run(sink);
    }
  }

  it("holds the resolve until a failing firing is abandoned after 3 attempts", async () => {
    process.env.ALERT_WEBHOOK_URL = "http://127.0.0.1:9/hook";
    try {
      await both(async (sink) => {
        const posted: string[] = [];
        const restore = installFetch((body) => {
          if (body.rule !== firing.rule) {
            return new Response(null, { status: 204 });
          }
          if (body.state === "firing") {
            return new Response(null, { status: 500 });
          }
          posted.push(body.state);
          return new Response(null, { status: 204 });
        });
        const abandonedForRule = async () =>
          (await sink.listAbandoned()).filter((row) => row.rule === firing.rule);
        try {
          await commitAlerts(sink, [firing, resolved]);
          expect(posted).toEqual([]);
          expect(await abandonedForRule()).toEqual([]);
          await commitAlerts(sink, []);
          expect(posted).toEqual([]);
          expect(await abandonedForRule()).toEqual([]);
          await commitAlerts(sink, []);
          expect(posted).toEqual(["resolved"]);
          const abandoned = await abandonedForRule();
          expect(abandoned.map((row) => row.state)).toEqual(["firing"]);
          expect(abandoned[0]?.attempts).toBe(3);
          const html = renderOps({
            errors: [],
            metrics: [],
            ingest: [],
            signals: [],
            alerts: [],
            abandoned,
          });
          expect(html).toContain("<td>abandoned</td>");
        } finally {
          restore();
        }
      });
    } finally {
      delete process.env.ALERT_WEBHOOK_URL;
    }
  });

  it("posts a firing that fails once and then succeeds before its resolve", async () => {
    process.env.ALERT_WEBHOOK_URL = "http://127.0.0.1:9/hook";
    const once = { ...firing, rule: "p7_fix_once" };
    const done = { ...resolved, rule: "p7_fix_once" };
    try {
      await both(async (sink) => {
        const posted: string[] = [];
        let failures = 0;
        const restore = installFetch((body) => {
          if (body.rule !== once.rule) {
            return new Response(null, { status: 204 });
          }
          if (body.state === "firing" && failures === 0) {
            failures += 1;
            return new Response(null, { status: 500 });
          }
          posted.push(body.state);
          return new Response(null, { status: 204 });
        });
        try {
          await commitAlerts(sink, [once, done]);
          expect(posted).toEqual([]);
          await commitAlerts(sink, []);
          expect(posted).toEqual(["firing", "resolved"]);
          expect(posted.indexOf("resolved")).toBeGreaterThan(posted.indexOf("firing"));
        } finally {
          restore();
        }
      });
    } finally {
      delete process.env.ALERT_WEBHOOK_URL;
    }
  });
});

describe("nightly refresh before ok", () => {
  it("runs the view refresh before the run is marked ok", async () => {
    const order: string[] = [];
    const runs = new MemoryIngestRunStore();
    await runNightly({
      clock: { now: () => new Date("2024-06-18T16:00:00.000Z") },
      runs,
      alerts: new MemoryAlertSink(),
      source: {
        async run() {
          order.push("source");
          return { rows: 1 };
        },
      },
      beforeOk: async () => {
        order.push("refresh");
        const latest = await runs.latest();
        expect(latest?.status).toBe("running");
      },
    });
    expect(order).toEqual(["source", "refresh"]);
    expect((await runs.latest())?.status).toBe("ok");
    const cli = readFileSync(`${repoRoot()}/api/src/cli/refresh-nightly.ts`, "utf8");
    expect(cli).toMatch(/beforeOk:\s*\(\)\s*=>\s*refreshBoardView/);
    expect(cli).not.toMatch(/await runNightly[\s\S]*await refreshBoardView/);
  });
});

describe("statement timeout http status", () => {
  it("returns JSON 503 from buildHttpServer when the query is 57014", async () => {
    const repo = {
      async ping() {
        return "ok" as const;
      },
      async listTeams() {
        throw Object.assign(new Error("canceling statement due to statement timeout"), {
          code: "57014",
        });
      },
    } as unknown as StatsRepository;
    const server = buildHttpServer(repo);
    const port = await listen(server);
    try {
      const response = await request(port, "/graphql", {
        method: "POST",
        body: JSON.stringify({ query: "{ teams { id } }" }),
        headers: {
          "content-type": "application/json",
          "x-request-id": "req-m3",
        },
      });
      expect(response.status).toBe(503);
      expect(JSON.parse(response.body)).toEqual({
        error: "statement timeout",
        requestId: "req-m3",
      });
    } finally {
      server.close();
    }
  });

  it("rewrites a page 500 into the same JSON 503", async () => {
    hookRequests();
    const server = http.createServer((req, res) => {
      try {
        mapDatabaseError(
          Object.assign(new Error("canceling statement due to statement timeout"), {
            code: "57014",
          }),
        );
      } catch {
        res.writeHead(500, { "content-type": "text/html" });
        res.end("<html>error</html>");
      }
      void req;
    });
    const port = await listen(server);
    try {
      const response = await request(port, "/board", {
        headers: { "x-request-id": "req-page" },
      });
      expect(response.status).toBe(503);
      expect(JSON.parse(response.body)).toEqual({
        error: "statement timeout",
        requestId: "req-page",
      });
    } finally {
      server.close();
    }
  });
});

describe("address redaction", () => {
  it("redacts a fullwidth at-sign after NFKC normalization", () => {
    expect(redactAddresses("admin\uFF20localhost")).toBe("[redacted]");
    expect(redactAddresses("admin\uFF20localhost")).not.toContain("admin");
  });
});

describe("p7.1 docs", () => {
  it("states the demo seed as about 9 MB with the last measured byte count", () => {
    for (const file of ["README.md", "docs/hld.md", "tasks/D20.md"]) {
      const text = readFileSync(`${repoRoot()}/${file}`, "utf8");
      expect(text).toContain("about 9 MB (varies by run; last measured ");
      expect(text).not.toContain("9,239,575 bytes");
    }
  });

  it("opens the schema notes at the latest migration", () => {
    const names = readFileSync(`${repoRoot()}/docs/schema.md`, "utf8");
    const latest = "0020_order_and_stamp.up.sql";
    expect(names.split("\n")[2]).toContain(latest.replace(".up.sql", ""));
  });

  it("records real EXPLAIN ANALYZE output for the board view", () => {
    const task = readFileSync(`${repoRoot()}/tasks/D22.md`, "utf8");
    expect(task).toContain("actual time=");
  });

  it("documents the visitor key and the Neon account cap", () => {
    const hld = readFileSync(`${repoRoot()}/docs/hld.md`, "utf8");
    const threat = readFileSync(`${repoRoot()}/docs/threat-model.md`, "utf8");
    expect(hld).toContain("20 GB");
    expect(hld).toContain("Vercel overwrites");
    expect(hld).toContain("per process");
    expect(threat).toContain("socket");
    expect(threat).not.toMatch(
      /key is the platform client IP \(`x-vercel-forwarded-for`, then `x-real-ip`\)/,
    );
  });

  it("shows abandoned deliveries on the ops page", () => {
    const page = readFileSync(`${repoRoot()}/web/app/ops/page.tsx`, "utf8");
    expect(page).toContain(">abandoned<");
  });
});
