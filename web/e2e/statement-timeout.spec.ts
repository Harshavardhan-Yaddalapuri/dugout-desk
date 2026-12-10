import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";

const require = createRequire(
  path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../api/package.json"),
);
const pg = require("pg") as typeof import("pg");

test("a locked teams table makes /board return JSON 503", async ({ request }) => {
  test.setTimeout(20_000);
  const databaseUrl =
    process.env.DATABASE_URL ?? "postgresql://dugout:dugout@127.0.0.1:5432/dugout";
  const client = new pg.Client({ connectionString: databaseUrl });
  await client.connect();
  await client.query("REFRESH MATERIALIZED VIEW CONCURRENTLY board_appearances");
  await client.query("BEGIN");
  await client.query("LOCK TABLE teams");
  try {
    const response = await request.get("http://127.0.0.1:3000/board", {
      headers: { "x-request-id": "lock-teams" },
      timeout: 15_000,
    });
    expect(response.status()).toBe(503);
    expect(await response.json()).toEqual({
      error: "statement timeout",
      requestId: "lock-teams",
    });
  } finally {
    await client.query("ROLLBACK");
    await client.end();
  }
});
