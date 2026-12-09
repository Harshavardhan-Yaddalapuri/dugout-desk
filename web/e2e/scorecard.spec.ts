import { expect, test } from "@playwright/test";

test("a final game shows the pitcher outcomes and the season rollup names n", async ({ page }) => {
  await page.route("**/*", (route) => {
    const url = route.request().url();
    if (url.startsWith("http://127.0.0.1") || url.startsWith("http://localhost")) {
      return route.continue();
    }
    return route.abort();
  });
  await page.goto("/scorecard/game/5001");
  const hit = page.locator("tr[data-person='101']");
  await expect(hit).toContainText("Down");
  await expect(hit).toContainText("down-pitches-yesterday");
  await expect(hit).toContainText("hit");
  await expect(hit).toContainText("no");
  const miss = page.locator("tr[data-person='102']");
  await expect(miss).toContainText("miss");
  await expect(miss).toContainText("12");
  await expect(page.locator("tr[data-person='103']")).toContainText("incomplete");
  await page.goto("/scorecard");
  await expect(page.getByText("Computed from the data loaded.")).toBeVisible();
  await expect(page.getByRole("row", { name: /2024-05/ })).toBeVisible();
  await expect(page.getByRole("link", { name: "Game 5001" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Game 5102" })).toBeVisible();
});
