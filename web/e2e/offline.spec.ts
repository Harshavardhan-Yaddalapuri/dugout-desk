import { expect, test } from "@playwright/test";

const paths = [
  "/board",
  "/matchup?date=2024-06-18&gamePk=618",
  "/cost?date=2024-06-18&gamePk=618&pitcher=1&pitches=15",
  "/live?gamePk=77001&replay=1&step=0",
  "/roster?date=2024-06-18",
  "/card?date=2024-06-18&gamePk=618",
];

test("board, grid, and card make no external request", async ({ page }) => {
  let external = 0;
  await page.route("**/*", (route) => {
    const url = route.request().url();
    if (url.startsWith("http://127.0.0.1") || url.startsWith("http://localhost")) {
      return route.continue();
    }
    external += 1;
    return route.abort();
  });
  for (const path of paths) {
    const response = await page.goto(path);
    expect(response?.ok()).toBeTruthy();
  }
  await expect(page.getByRole("heading", { name: "Recommendation" })).toBeVisible();
  expect(external).toBe(0);
});
