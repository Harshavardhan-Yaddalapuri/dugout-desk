import { createRequire } from "node:module";
import { expect, test } from "@playwright/test";

const { Client } = createRequire(new URL("../../api/package.json", import.meta.url))(
  "pg",
) as typeof import("pg");

const databaseUrl =
  process.env.DATABASE_URL ?? "postgresql://dugout:dugout@127.0.0.1:5432/dugout";

async function connect() {
  const client = new Client({
    connectionString: databaseUrl,
    application_name: "dugout-desk-soak",
  });
  await client.connect();
  return client;
}

async function waitForAlert(client: import("pg").Client, rule: string, started: number) {
  const deadline = started + 60_000;
  while (Date.now() < deadline) {
    const found = await client.query<{ state: string }>(
      "SELECT state FROM alerts WHERE rule = $1 AND state = 'firing'",
      [rule],
    );
    if (found.rows.length > 0) {
      return (Date.now() - started) / 1000;
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error(`${rule} did not fire within 60s`);
}

test("boom is 404 unless the test route flag is set", async ({ request }) => {
  const hidden = await request.get("http://127.0.0.1:3001/api/boom");
  expect(hidden.status()).toBe(404);
});

test("a thrown server error is stored and fires without opening ops", async ({ request }) => {
  const client = await connect();
  try {
    await client.query("DELETE FROM errors WHERE route = '/api/boom'");
    await client.query("DELETE FROM alerts WHERE rule = 'server_error'");
    const started = Date.now();
    const response = await request.get("/api/boom");
    expect(response.status()).toBe(500);
    const seconds = await waitForAlert(client, "server_error", started);
    console.log(`boom to server_error ${seconds.toFixed(1)}s`);
    expect(seconds).toBeLessThanOrEqual(60);
    const errors = await client.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM errors WHERE route = '/api/boom'",
    );
    expect(errors.rows[0]?.n).toBe(1);
    const ops = await request.get("/ops", { headers: { "x-admin-token": "desk-admin-test" } });
    expect(ops.status()).toBe(200);
    const html = await ops.text();
    expect(html).toContain("/api/boom");
    expect(html).not.toContain("user@example.com");
  } finally {
    await client.end();
  }
});

test("a stalled run fires even when a newer run succeeded", async () => {
  const client = await connect();
  const ids: number[] = [];
  try {
    await client.query("DELETE FROM alerts WHERE rule = 'ingest_stalled'");
    const inserted = await client.query<{ id: string }>(
      `INSERT INTO ingest_runs (kind, source, from_date, to_date, started_at, finished_at, ok, status)
       VALUES
         ('refresh', 'schedule', '2024-06-16', '2024-06-16', now() - interval '20 minutes', NULL, false, 'running'),
         ('refresh', 'schedule', '2024-06-17', '2024-06-17', now() - interval '1 minute', now(), true, 'ok')
       RETURNING id`,
    );
    for (const row of inserted.rows) {
      ids.push(Number(row.id));
    }
    const started = Date.now();
    const seconds = await waitForAlert(client, "ingest_stalled", started);
    console.log(`stall to ingest_stalled ${seconds.toFixed(1)}s`);
    expect(seconds).toBeLessThanOrEqual(60);
  } finally {
    if (ids.length > 0) {
      await client.query("DELETE FROM ingest_runs WHERE id = ANY($1::bigint[])", [ids]);
    }
    await client.query("DELETE FROM alerts WHERE rule = 'ingest_stalled'");
    await client.end();
  }
});

async function metricTotals(client: import("pg").Client) {
  const rows = await client.query<{ route: string; count: number; error_count: number }>(
    "SELECT route, count, error_count FROM request_metrics",
  );
  const sum = (route: string, field: "count" | "error_count") =>
    rows.rows.filter((row) => row.route === route).reduce((total, row) => total + row[field], 0);
  return {
    board: sum("/board", "count"),
    how: sum("/how", "count"),
    boom: sum("/api/boom", "count"),
    boomErrors: sum("/api/boom", "error_count"),
  };
}

test("real traffic lands in request metrics", async ({ request }) => {
  const client = await connect();
  try {
    const before = await metricTotals(client);
    for (let index = 0; index < 20; index += 1) {
      expect((await request.get("/board")).status()).toBe(200);
    }
    expect((await request.get("/how")).status()).toBe(200);
    expect((await request.get("/api/boom")).status()).toBe(500);
    const deadline = Date.now() + 30_000;
    let after = before;
    while (Date.now() < deadline) {
      after = await metricTotals(client);
      if (
        after.board - before.board >= 20 &&
        after.how - before.how >= 1 &&
        after.boomErrors - before.boomErrors >= 1
      ) {
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 300));
    }
    expect(after.board - before.board).toBe(20);
    expect(after.how - before.how).toBe(1);
    expect(after.boom - before.boom).toBe(1);
    expect(after.boomErrors - before.boomErrors).toBe(1);
    const ops = await request.get("/ops", { headers: { "x-admin-token": "desk-admin-test" } });
    const html = await ops.text();
    expect(html).not.toContain("no-data");
  } finally {
    await client.end();
  }
});
