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
  await expect(page.locator("head meta[http-equiv='refresh']")).toHaveAttribute("content", "20");
  const ranked = page.locator("[data-ranked] [data-person]");
  await expect(ranked).toHaveCount(3);
  await expect(ranked.nth(0)).toHaveAttribute("data-person", "1");
  await expect(ranked.nth(1)).toHaveAttribute("data-person", "2");
  await expect(ranked.nth(2)).toHaveAttribute("data-person", "4");
  await expect(ranked.nth(0)).not.toContainText("Down tomorrow if used now");
  await expect(ranked.nth(1)).toContainText("Down tomorrow if used now");
  await expect(page.locator("[data-burned] [data-person='9']")).toContainText("Rex");
  await expect(page.locator("[data-ranked] [data-person='9']")).toHaveCount(0);
  const scroll = await page.evaluate(() => ({
    width: document.documentElement.scrollWidth,
    client: document.documentElement.clientWidth,
  }));
  expect(scroll.width).toBeLessThanOrEqual(scroll.client);
});

test("replay step 1 ranks the left-handed batter differently", async ({ page }) => {
  await page.route("**/*", (route) => {
    const url = route.request().url();
    if (url.startsWith("http://127.0.0.1") || url.startsWith("http://localhost")) {
      return route.continue();
    }
    return route.abort();
  });
  const response = await page.goto("/live?gamePk=77001&replay=1&step=1");
  expect(response?.status()).toBe(200);
  const ranked = page.locator("[data-ranked] [data-person]");
  await expect(ranked.nth(0)).toHaveAttribute("data-person", "2");
  await expect(ranked.nth(1)).toHaveAttribute("data-person", "1");
  await expect(ranked.nth(2)).toHaveAttribute("data-person", "4");
});

test("a bad replay step is 400", async ({ request }) => {
  for (const step of ["6", "-1", "foo", "1.5"]) {
    const response = await request.get(`/live?gamePk=77001&replay=1&step=${step}`);
    expect(response.status()).toBe(400);
  }
});

test("LIVE_POLL off degrades to the pre-game board", async ({ request }) => {
  const response = await request.get("/live?gamePk=618");
  expect(response.status()).toBe(200);
  const body = await response.text();
  expect(body).toContain("not live");
  expect(body).toContain("Ace");
});
