import { expect, test } from "@playwright/test";

const base = "/cost?date=2024-06-18&gamePk=618";

test("a bad pitch count, an unknown arm, and a Down arm are 400", async ({ request }) => {
  for (const pitches of ["0", "121", "ten"]) {
    const response = await request.get(`${base}&pitcher=1&pitches=${pitches}`);
    expect(response.status()).toBe(400);
  }
  expect((await request.get(`${base}&pitcher=999&pitches=10`)).status()).toBe(400);
  expect((await request.get(`${base}&pitcher=3&pitches=10`)).status()).toBe(400);
});

test("35 pitches tonight puts that arm Down tomorrow", async ({ page }) => {
  await page.route("**/*", (route) => {
    const url = route.request().url();
    if (url.startsWith("http://127.0.0.1") || url.startsWith("http://localhost")) {
      return route.continue();
    }
    return route.abort();
  });
  const response = await page.goto(`${base}&pitcher=1&pitches=35`);
  expect(response?.status()).toBe(200);
  await expect(page.getByRole("main")).toContainText("2024-06-19");
  await expect(page.getByRole("main")).toContainText("Available to Down");
});
