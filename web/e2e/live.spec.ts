import { expect, test } from "@playwright/test";

test.use({ viewport: { width: 390, height: 844 } });

test("replay at 390px shows the half-inning and does not scroll sideways", async ({ page }) => {
  await page.route("**/*", (route) => {
    const url = route.request().url();
    if (url.startsWith("http://127.0.0.1") || url.startsWith("http://localhost")) {
      return route.continue();
    }
    return route.abort();
  });
  const response = await page.goto("/live?gamePk=77001&replay=1&step=0");
  expect(response?.status()).toBe(200);
  await expect(page.getByRole("main")).toContainText("Inning 1 top");
  await expect(page.getByRole("main")).toContainText("warm-up status: not in the public feed");
  const scroll = await page.evaluate(() => ({
    width: document.documentElement.scrollWidth,
    client: document.documentElement.clientWidth,
  }));
  expect(scroll.width).toBeLessThanOrEqual(scroll.client);
});

test("LIVE_POLL off degrades to the pre-game board", async ({ request }) => {
  const response = await request.get("/live?gamePk=618");
  expect(response.status()).toBe(200);
  const body = await response.text();
  expect(body).toContain("not live");
  expect(body).toContain("Ace");
});
