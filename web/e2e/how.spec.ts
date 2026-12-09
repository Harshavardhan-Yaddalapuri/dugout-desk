import { expect, test } from "@playwright/test";

test("the how page states the live 7-day cutoff and the board fields", async ({ page }) => {
  await page.route("**/*", (route) => {
    const url = route.request().url();
    if (url.startsWith("http://127.0.0.1") || url.startsWith("http://localhost")) {
      return route.continue();
    }
    return route.abort();
  });
  await page.goto("/how");
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { name: "How this is computed" })).toBeVisible();
  await expect(main.getByText("75 or more pitches in 7 days")).toBeVisible();
  await expect(main.getByText("Pitcher is the name on the active roster.")).toBeVisible();
  await expect(main.getByText("Pitches 3d sums pitches")).toBeVisible();
  await page.goto("/board");
  await expect(page.getByRole("main").getByRole("link", { name: "How this is computed" })).toBeVisible();
  await expect(page.getByRole("contentinfo").getByRole("link", { name: "How this is computed" })).toBeVisible();
});
