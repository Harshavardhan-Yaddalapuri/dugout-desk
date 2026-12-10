import { expect, test } from "@playwright/test";

test("what changed names the previous game and a reason", async ({ page }) => {
  await page.route("**/*", (route) => {
    const url = route.request().url();
    if (url.startsWith("http://127.0.0.1") || url.startsWith("http://localhost")) {
      return route.continue();
    }
    return route.abort();
  });
  await page.goto("/board");
  const section = page.getByRole("region", { name: "What changed" });
  await expect(section).toContainText("Compared with 2024-06-17.");
  await expect(section).toContainText(
    "Bea: pitched in another game today, start order unknown",
  );
  await expect(section).toContainText("Cy: 30 or more pitches yesterday");
  await expect(section.getByRole("heading", { name: "More available" })).toBeVisible();
  await expect(section.getByRole("heading", { name: "Less available" })).toBeVisible();
  await expect(section.getByRole("heading", { name: "Roster changes" })).toBeVisible();
});

test("fixed date lists pitchers in order with reasons and no zero for an empty row", async ({
  page,
}) => {
  await page.route("**/*", (route) => {
    const url = route.request().url();
    if (url.startsWith("http://127.0.0.1") || url.startsWith("http://localhost")) {
      return route.continue();
    }
    return route.abort();
  });
  await page.goto("/board");
  const ids = await page.locator("tbody tr").evaluateAll((rows) =>
    rows.map((row) => row.getAttribute("data-person")),
  );
  expect(ids).toEqual(["1", "7", "4", "2", "5", "3"]);
  await expect(page.getByRole("row", { name: /Bea/ })).toContainText("pitched yesterday");
  await expect(page.getByRole("row", { name: /Cy/ })).toContainText(
    "30 or more pitches yesterday",
  );
  const ace = page.locator("tbody tr[data-person='1']");
  await expect(ace).toContainText("no appearances in 7 days");
  await expect(ace).not.toContainText("0");
  await expect(page.getByRole("status")).toContainText("data may be stale");
  await expect(page.getByText("p2-board")).toBeVisible();
  if (process.env.SCREENSHOT === "1") {
    await page.screenshot({
      path: new URL("../../docs/img/board.png", import.meta.url).pathname,
      fullPage: true,
    });
  }
});

test("every numeric cell opens at least one appearance and a gameday link", async ({ page }) => {
  await page.route("**/*", (route) => {
    const url = route.request().url();
    if (url.startsWith("http://127.0.0.1") || url.startsWith("http://localhost")) {
      return route.continue();
    }
    return route.abort();
  });
  await page.goto("/board");
  const cells = page.locator("tbody button[data-metric]");
  const count = await cells.count();
  expect(count).toBeGreaterThan(0);
  for (let index = 0; index < count; index += 1) {
    const button = cells.nth(index);
    const label = (await button.innerText()).trim();
    const metric = await button.getAttribute("data-metric");
    await button.click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByText(/appearance \d+/).first()).toBeVisible();
    await expect(dialog.locator("a[href*='mlb.com/gameday/']").first()).toBeVisible();
    const text = await dialog.innerText();
    if (metric === "daysRest") {
      expect(text).toContain(`last pitched`);
      expect(text).toContain(`${label} days of rest`);
      expect(text).not.toContain("Total pitches");
    } else if (metric?.startsWith("pitches")) {
      expect(text).toContain(
        label === "incomplete" ? "Total pitches incomplete" : `Total pitches ${label}`,
      );
    } else if (metric?.startsWith("batters")) {
      expect(text).toContain(
        label === "incomplete" ? "Total batters faced incomplete" : `Total batters faced ${label}`,
      );
    }
    await page.getByRole("button", { name: "Close" }).click();
  }
  const bea = page.locator("tbody tr[data-person='2']");
  await bea.getByRole("button", { name: "10", exact: true }).first().click();
  const pitches = page.getByRole("dialog");
  await expect(pitches).toContainText("10 pitches");
  await expect(pitches).toContainText("3 batters faced");
  await expect(pitches).toContainText("Total pitches 10");
  await page.getByRole("button", { name: "Close" }).click();
  await bea.getByRole("button", { name: "incomplete", exact: true }).first().click();
  const incomplete = page.getByRole("dialog");
  await expect(incomplete).toContainText("Total batters faced incomplete");
  await page.getByRole("button", { name: "Close" }).click();
  await bea.getByRole("button", { name: "0", exact: true }).click();
  const rest = page.getByRole("dialog");
  await expect(rest).toContainText("last pitched 2024-06-17, 0 days of rest");
  await expect(rest).not.toContainText("Total pitches");
  await page.getByRole("button", { name: "Close" }).click();
});

test("three hundred board reads stay within the pool", async ({ request }) => {
  test.setTimeout(180_000);
  const { createRequire } = await import("node:module");
  const { Client } = createRequire(
    new URL("../../api/package.json", import.meta.url),
  )("pg") as typeof import("pg");
  const databaseUrl =
    process.env.DATABASE_URL ?? "postgresql://dugout:dugout@127.0.0.1:5432/dugout";
  const client = new Client({
    connectionString: databaseUrl,
    application_name: "dugout-desk-soak",
  });
  await client.connect();
  const connections = async () => {
    const result = await client.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM pg_stat_activity
       WHERE usename = 'dugout'
         AND application_name = 'dugout-desk'`,
    );
    return result.rows[0]?.n ?? 0;
  };
  let maxSeen = 0;
  let non200 = 0;
  let sent = 0;
  const note = async () => {
    maxSeen = Math.max(maxSeen, await connections());
  };
  const ops = await request.get("/ops", { headers: { "x-admin-token": "desk-admin-test" } });
  const clientError = await request.post("/api/client-error", {
    data: { message: "soak", route: "/board" },
    headers: { "content-type": "application/json" },
  });
  const event = await request.post("/api/event", {
    data: { name: "board_viewed", props: {} },
    headers: { "content-type": "application/json", "x-real-ip": "10.9.9.9" },
  });
  sent += 3;
  if (ops.status() !== 200 || clientError.status() !== 204 || event.status() !== 204) {
    non200 += 1;
  }
  for (let index = 0; index < 300; index += 1) {
    const response = await request.get("/board");
    const cost = await request.get("/cost?date=2024-06-18&gamePk=618&pitcher=1&pitches=15");
    const live = await request.get("/live?gamePk=618");
    sent += 3;
    if (cost.status() !== 200 || live.status() !== 200) {
      non200 += 1;
    }
    if (response.status() !== 200) {
      non200 += 1;
    }
    await note();
  }
  const concurrent = [
    ...Array.from({ length: 50 }, () => request.get("/board")),
    ...Array.from({ length: 40 }, () =>
      request.get("/ops", { headers: { "x-admin-token": "desk-admin-test" } }),
    ),
  ];
  sent += concurrent.length;
  await note();
  const responses = await Promise.all(concurrent);
  await note();
  for (const response of responses) {
    if (response.status() !== 200) {
      non200 += 1;
    }
  }
  expect(non200).toBe(0);
  expect(maxSeen).toBeLessThanOrEqual(3);
  expect(sent).toBe(993);
  console.log(`soak requests=${sent} non200=${non200} maxConnections=${maxSeen}`);
  await client.end();
});

test("fifty board responses stay under 150 ms at p95", async ({ request }) => {
  for (let index = 0; index < 5; index += 1) {
    await request.get("/board");
  }
  const samples: number[] = [];
  for (let index = 0; index < 50; index += 1) {
    const start = performance.now();
    const response = await request.get("/board");
    expect(response.ok()).toBeTruthy();
    samples.push(performance.now() - start);
  }
  samples.sort((left, right) => left - right);
  const p95 = samples[Math.ceil(samples.length * 0.95) - 1] ?? 0;
  expect(p95).toBeLessThan(150);
  if (process.env.PERF_WRITE === "1") {
    const { readFileSync, writeFileSync } = await import("node:fs");
    const file = new URL("../../results/perf-p2.json", import.meta.url);
    const current = JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>;
    current.server = {
      runs: 50,
      warmup: 5,
      boardP95Ms: Math.round(p95 * 1000) / 1000,
      assumptions:
        "HTTP GET /board on the local Next server, Postgres seeded from the desk fixtures, 5 warmup requests dropped",
    };
    writeFileSync(file, `${JSON.stringify(current, null, 2)}\n`);
  }
});
