import { expect, test } from "@playwright/test";

test("unknown roster facts are not shown as eligible", async ({ page }) => {
  await page.route("**/*", (route) => {
    const url = route.request().url();
    if (url.startsWith("http://127.0.0.1") || url.startsWith("http://localhost")) {
      return route.continue();
    }
    return route.abort();
  });
  const response = await page.goto("/roster?date=2024-06-18");
  expect(response?.status()).toBe(200);
  const text = await page.getByRole("main").innerText();
  expect(text).toContain("Ira");
  expect(text).toContain("earliest return 2024-06-11");
  expect(text).toContain("computed, not confirmed");
  expect(text).toContain("Omar");
  expect(text).toContain("optioned yes");
  expect(text).toContain("minors (level not confirmed)");
  expect(text).toContain("Ned");
  expect(text).toContain("IL unknown");
  expect(text).toContain("option status unknown");
  expect(text).not.toMatch(/\beligible\b/i);
});
