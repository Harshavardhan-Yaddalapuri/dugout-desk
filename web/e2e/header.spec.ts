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
  await expect(page.getByText("vs AWY").first()).toBeVisible();
  await expect(page.getByText("Home Park").first()).toBeVisible();
});

test("a TBD club starter still names the opposing probable", async ({ page }) => {
  await page.goto("/?date=2024-07-03");
  await expect(page.getByText("Away Starter")).toBeVisible();
  await expect(page.getByText("HOM TBD")).toBeVisible();
});

test("bad dates do not fall back to another card", async ({ page }) => {
  for (const date of ["nope", "2024-13-40"]) {
    const response = await page.goto(`/?date=${date}`);
    expect(response?.status()).toBe(404);
  }
  const huge = await page.goto("/game/100000000000000000000");
  expect(huge?.status()).toBe(404);
  const outside = await page.goto("/?date=2022-04-01");
  expect(outside?.status()).toBe(200);
  await expect(page.getByText("No games on 2022-04-01")).toBeVisible();
  await expect(page.getByText("8101")).toHaveCount(0);
});
