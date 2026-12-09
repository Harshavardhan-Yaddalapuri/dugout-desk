import { expect, test } from "@playwright/test";

test("a cell names its split and an empty pairing says no data", async ({ page }) => {
  let external = 0;
  await page.route("**/*", (route) => {
    const url = route.request().url();
    if (url.startsWith("http://127.0.0.1") || url.startsWith("http://localhost")) {
      return route.continue();
    }
    external += 1;
    return route.abort();
  });
  await page.goto("/matchup?date=2024-06-18&gamePk=618");
  await expect(page.getByRole("main")).toContainText("Down");
  await expect(page.getByRole("cell", { name: "no data" }).first()).toBeVisible();
  const bea = page.locator("tr[data-person='2']");
  await bea.getByRole("button").first().click();
  const tip = page.getByRole("tooltip");
  await expect(tip).toContainText("Batter 201");
  await expect(tip).toContainText("vs R");
  await expect(tip).toContainText("window 2023-2025");
  await expect(tip).toContainText("40 PA");
  await expect(tip).toContainText("16 on base");
  await expect(tip).toContainText("raw 0.400");
  await expect(tip).toContainText("league mean");
  await expect(tip).toContainText("prior weight");
  expect(external).toBe(0);
  if (process.env.SCREENSHOT === "1") {
    await page.screenshot({
      path: new URL("../../docs/img/matchup.png", import.meta.url).pathname,
      fullPage: true,
    });
  }
});

test("the matchup page does not scroll sideways at 390px", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/matchup?date=2024-06-18&gamePk=618");
  const scroll = await page.evaluate(() => ({
    width: document.documentElement.scrollWidth,
    client: document.documentElement.clientWidth,
  }));
  expect(scroll.width).toBeLessThanOrEqual(scroll.client);
  const grid = page.locator("[data-grid]");
  const wider = await grid.evaluate((node) => node.scrollWidth > node.clientWidth);
  expect(wider).toBe(true);
});
