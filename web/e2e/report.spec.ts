import { expect, test } from "@playwright/test";

test("a cell report shows up on the admin list and html stays text", async ({ page, context, request }) => {
  await page.route("**/*", (route) => {
    const url = route.request().url();
    if (url.startsWith("http://127.0.0.1") || url.startsWith("http://localhost")) {
      return route.continue();
    }
    return route.abort();
  });
  const hidden = await request.get("/admin/reports");
  expect(hidden.status()).toBe(404);
  await page.goto("/board");
  const bea = page.locator("tr[data-person='2']");
  const pitch = bea.locator("td", { has: page.locator("button[data-metric='pitches3d']") });
  await pitch.getByRole("button", { name: "Report" }).click();
  await pitch.getByLabel("Note").fill("<b>wrong</b>");
  await pitch.getByRole("button", { name: "Send report" }).click();
  await expect(pitch.getByText("saved")).toBeVisible();
  await context.addCookies([
    {
      name: "admin_token",
      value: "desk-admin-test",
      url: "http://127.0.0.1:3000",
    },
  ]);
  await page.goto("/admin/reports");
  await expect(page.getByRole("heading", { name: "Reports" })).toBeVisible();
  await expect(page.getByText("2024-06-18/2/pitches3d")).toBeVisible();
  const html = await page.content();
  expect(html).toContain("&lt;b&gt;wrong&lt;/b&gt;");
  expect(html).not.toContain("<b>wrong</b>");
});
