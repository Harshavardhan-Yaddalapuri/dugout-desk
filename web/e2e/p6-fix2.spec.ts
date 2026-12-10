import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { expect, test } from "@playwright/test";

const { Client } = createRequire(new URL("../../api/package.json", import.meta.url))(
  "pg",
) as typeof import("pg");

const databaseUrl =
  process.env.DATABASE_URL ?? "postgresql://dugout:dugout@127.0.0.1:5432/dugout";

const routeSource = readFileSync(
  new URL("../../api/src/observe/routes.ts", import.meta.url),
  "utf8",
);
const templates = [...routeSource.matchAll(/"([^"]+)"/g)].map((match) => match[1] ?? "");

function concrete(template: string): string {
  return template.replaceAll(":gamePk", "618");
}

async function connect() {
  const client = new Client({
    connectionString: databaseUrl,
    application_name: "dugout-desk-soak",
  });
  await client.connect();
  return client;
}

test("every route returns the request id", async ({ request }) => {
  expect(templates.length).toBeGreaterThan(10);
  for (const [index, template] of templates.entries()) {
    const path = concrete(template ?? "/");
    const kept = `kept-${index}`;
    const ok = await request.get(path, { headers: { "x-request-id": kept } });
    expect(ok.headers()["x-request-id"], path).toBe(kept);
    const replaced = await request.get(path, { headers: { "x-request-id": "bad id" } });
    const fresh = replaced.headers()["x-request-id"] ?? "";
    expect(fresh, path).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    );
    expect(fresh).not.toBe("bad id");
  }
});

test("a client error route cannot store free text", async ({ request }) => {
  const client = await connect();
  try {
    const response = await request.post("/api/client-error", {
      headers: {
        "content-type": "application/json",
        host: "127.0.0.1:3000",
        "x-real-ip": "10.7.7.7",
      },
      data: { message: "client boom", route: "user@example.com?x=1" },
    });
    expect(response.status()).toBe(204);
    const stored = await client.query<{ route: string }>(
      "SELECT route FROM errors WHERE message = 'client boom' ORDER BY at DESC LIMIT 1",
    );
    expect(stored.rows[0]?.route).toBe("other");
    const ops = await request.get("/ops", { headers: { "x-admin-token": "desk-admin-test" } });
    expect(await ops.text()).not.toContain("user@example.com");
  } finally {
    await client.end();
  }
});

test("unknown paths share one metrics row per minute", async ({ request }) => {
  test.setTimeout(60_000);
  const client = await connect();
  try {
    for (let index = 0; index < 800; index += 40) {
      await Promise.all(
        Array.from({ length: 40 }, (_, offset) => {
          const id = index + offset;
          return request.get(`/flood/${id}?q=secret-${id}`);
        }),
      );
    }
    const deadline = Date.now() + 30_000;
    let total = 0;
    while (Date.now() < deadline) {
      const sum = await client.query<{ n: number }>(
        "SELECT coalesce(sum(count), 0)::int AS n FROM request_metrics WHERE route = 'other'",
      );
      total = sum.rows[0]?.n ?? 0;
      if (total >= 800) {
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 300));
    }
    expect(total).toBeGreaterThanOrEqual(800);
    const dupes = await client.query(
      `SELECT bucket FROM request_metrics WHERE route = 'other'
       GROUP BY bucket HAVING count(*) > 1`,
    );
    expect(dupes.rows).toHaveLength(0);
    const leaked = await client.query(
      `SELECT route FROM request_metrics
       WHERE route LIKE '%flood%' OR route LIKE '%secret%' OR route LIKE '%@%'`,
    );
    expect(leaked.rows).toHaveLength(0);
  } finally {
    await client.end();
  }
});
