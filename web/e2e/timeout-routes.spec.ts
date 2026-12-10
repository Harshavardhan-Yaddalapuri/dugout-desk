import { spawn, type ChildProcess } from "node:child_process";
import { readFileSync } from "node:fs";
import http from "node:http";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const require = createRequire(path.join(root, "api/package.json"));
const pg = require("pg") as typeof import("pg");

const databaseUrl =
  process.env.DATABASE_URL ?? "postgresql://dugout:dugout@127.0.0.1:5432/dugout";
const origin = "http://127.0.0.1:3000";

const templates = [
  ...readFileSync(path.join(root, "api/src/observe/routes.ts"), "utf8").matchAll(/"([^"]+)"/g),
].map((match) => match[1] ?? "");

const LOCKED = [
  "teams",
  "people",
  "games",
  "appearances",
  "pitches",
  "roster_stints",
  "plate_appearances",
  "pitcher_constraints",
  "ingest_runs",
  "reports",
  "alerts",
  "alert_deliveries",
  "errors",
  "request_metrics",
  "events",
  "scorecard_entries",
  "roster_snapshots",
].join(", ");

type Target = {
  path: string;
  method: "GET" | "POST";
  data?: unknown;
  headers?: Record<string, string>;
};

function targetOf(template: string): Target {
  if (template === "/matchup" || template === "/card") {
    return { path: `${template}?date=2024-06-18&gamePk=618`, method: "GET" };
  }
  if (template === "/cost") {
    return { path: "/cost?date=2024-06-18&gamePk=618&pitcher=1&pitches=15", method: "GET" };
  }
  if (template === "/live") {
    return { path: "/live?gamePk=618", method: "GET" };
  }
  if (template === "/roster") {
    return { path: "/roster?date=2024-06-18", method: "GET" };
  }
  if (template === "/ops" || template === "/admin/reports") {
    return { path: template, method: "GET", headers: { "x-admin-token": "desk-admin-test" } };
  }
  if (template === "/api/report") {
    return { path: template, method: "POST", data: { cellPath: "2024-06-18/2/pitches3d" } };
  }
  if (template === "/api/event") {
    return { path: template, method: "POST", data: { name: "board_viewed", props: {} } };
  }
  if (template === "/api/client-error") {
    return { path: template, method: "POST", data: { message: "timeout", route: "/board" } };
  }
  return { path: template.replaceAll(":gamePk", "618"), method: "GET" };
}

async function lockTeams(): Promise<InstanceType<typeof pg.Client>> {
  const client = new pg.Client({ connectionString: databaseUrl });
  await client.connect();
  await client.query("REFRESH MATERIALIZED VIEW CONCURRENTLY board_appearances");
  await client.query("BEGIN");
  await client.query(`LOCK TABLE ${LOCKED}`);
  return client;
}

function httpCall(
  url: string,
  init: { method?: string; headers?: Record<string, string>; body?: string; abortMs?: number },
): Promise<{ status: number; header: string | undefined; body: string }> {
  const target = new URL(url);
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: target.hostname,
        port: target.port,
        path: `${target.pathname}${target.search}`,
        method: init.method ?? "GET",
        headers: init.headers,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (chunk: Buffer) => chunks.push(chunk));
        res.on("end", () => {
          const header = res.headers["x-request-id"];
          resolve({
            status: res.statusCode ?? 0,
            header: Array.isArray(header) ? header[0] : header,
            body: Buffer.concat(chunks).toString("utf8"),
          });
        });
      },
    );
    req.on("error", (error) => {
      if (init.abortMs) {
        resolve({ status: 0, header: undefined, body: "" });
        return;
      }
      reject(error);
    });
    if (init.abortMs) {
      setTimeout(() => req.destroy(), init.abortMs);
    }
    if (init.body) {
      req.write(init.body);
    }
    req.end();
  });
}

async function startGraphql(): Promise<ChildProcess> {
  const env = { ...process.env, PORT: "4050", DATA_MODE: "postgres", DATABASE_URL: databaseUrl };
  delete env.LIVE_POLL;
  const child = spawn("pnpm", ["--filter", "@dugout-desk/api", "exec", "tsx", "src/server.ts"], {
    cwd: root,
    env,
    stdio: "ignore",
  });
    const deadline = Date.now() + 15_000;
    while (Date.now() < deadline) {
      try {
        const response = await httpCall("http://127.0.0.1:4050/healthz", {});
        if (response.status === 200) {
          return child;
        }
      } catch {
        await new Promise((resolve) => setTimeout(resolve, 200));
      }
    }
  child.kill();
  throw new Error("graphql did not answer");
}

test("an aborted board request does not poison that request id", async () => {
  test.setTimeout(20_000);
  const client = await lockTeams();
  try {
    const started = Date.now();
    await httpCall(`${origin}/board`, {
      headers: { "x-request-id": "abort-board" },
      abortMs: 1_500,
    });
    const remain = 4_000 - (Date.now() - started);
    if (remain > 0) {
      await new Promise((resolve) => setTimeout(resolve, remain));
    }
    const how = await httpCall(`${origin}/how`, { headers: { "x-request-id": "abort-board" } });
    expect(how.status).toBe(200);
    expect(how.header).toBe("abort-board");
  } finally {
    await client.query("ROLLBACK");
    await client.end();
  }
});

test("healthy requests stay 200 while a board query is locked", async () => {
  test.setTimeout(20_000);
  const client = await lockTeams();
  try {
    const board = httpCall(`${origin}/board`, { headers: { "x-request-id": "lock-board" } });
    await new Promise((resolve) => setTimeout(resolve, 300));
    const how = await httpCall(`${origin}/how`, { headers: { "x-request-id": "healthy-how" } });
    const glossary = await httpCall(`${origin}/glossary`, {
      headers: { "x-request-id": "healthy-glossary" },
    });
    expect(how.status).toBe(200);
    expect(glossary.status).toBe(200);
    expect(how.header).toBe("healthy-how");
    expect(glossary.header).toBe("healthy-glossary");
    const locked = await board;
    expect(locked.status).toBe(503);
    expect(JSON.parse(locked.body)).toEqual({
      error: "statement timeout",
      requestId: "lock-board",
    });
  } finally {
    await client.query("ROLLBACK");
    await client.end();
  }
});

test("every route is 200 or JSON 503 while its tables are locked", async () => {
  test.setTimeout(120_000);
  expect(templates.length).toBeGreaterThan(10);
  const graphql = await startGraphql();
  const client = await lockTeams();
  const rows: string[] = [];
  try {
    for (const [index, template] of templates.entries()) {
      const target = targetOf(template ?? "/");
      const requestId = `lock-${index}`;
      const response = await httpCall(`${origin}${target.path}`, {
        method: target.method,
        headers: {
          "x-request-id": requestId,
          ...(target.data ? { "content-type": "application/json" } : {}),
          ...target.headers,
        },
        body: target.data ? JSON.stringify(target.data) : undefined,
      });
      rows.push(`${response.status} ${template}`);
      if (template === "/api/boom") {
        expect(response.status, template).toBe(500);
        continue;
      }
      expect([200, 503], `${template} ${response.status}`).toContain(response.status);
      if (response.status === 503) {
        expect(JSON.parse(response.body)).toEqual({ error: "statement timeout", requestId });
      }
      if (template === "/how" || template === "/glossary") {
        expect(response.status, template).toBe(200);
      }
      if (
        template === "/" ||
        template === "/board" ||
        template === "/matchup" ||
        template === "/live"
      ) {
        expect(response.status, template).toBe(503);
      }
    }
    const requestId = "lock-graphql";
    const graphqlResponse = await httpCall("http://127.0.0.1:4050/graphql", {
      method: "POST",
      headers: { "content-type": "application/json", "x-request-id": requestId },
      body: JSON.stringify({ query: "{ teams { id } }" }),
    });
    rows.push(`${graphqlResponse.status} /graphql`);
    expect(graphqlResponse.status).toBe(503);
    expect(JSON.parse(graphqlResponse.body)).toEqual({
      error: "statement timeout",
      requestId,
    });
    console.log(rows.join("\n"));
  } finally {
    await client.query("ROLLBACK");
    await client.end();
    graphql.kill();
  }
});
