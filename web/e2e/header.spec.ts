import { expect, test } from "@playwright/test";

test("doubleheader date shows both gamePks", async ({ page }) => {
  await page.route("**/*", (route) => {
    const url = route.request().url();
    if (url.startsWith("http://127.0.0.1") || url.startsWith("http://localhost")) {
      return route.continue();
    }
    return route.abort();
  });
  await page.goto("/?date=2024-07-02");
  await expect(page.getByText("8101")).toBeVisible();
  await expect(page.getByText("8102")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Doubleheader" })).toBeVisible();
});
