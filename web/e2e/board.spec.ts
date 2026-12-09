import { expect, test } from "@playwright/test";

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
  await expect(page.getByRole("status")).toContainText("Affected: schedule, roster.");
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
  const cells = page.locator("tbody button");
  const count = await cells.count();
  expect(count).toBeGreaterThan(0);
  for (let index = 0; index < count; index += 1) {
    await cells.nth(index).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByText(/appearance \d+/).first()).toBeVisible();
    await expect(dialog.locator("a[href*='mlb.com/gameday/']").first()).toBeVisible();
    await page.getByRole("button", { name: "Close" }).click();
  }
  const bea = page.locator("tbody tr[data-person='2']");
  await bea.getByRole("button", { name: "10", exact: true }).first().click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("10 pitches");
  await expect(dialog).toContainText("3 batters faced");
  await expect(dialog).toContainText("Total pitches 10");
  await page.getByRole("button", { name: "Close" }).click();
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
