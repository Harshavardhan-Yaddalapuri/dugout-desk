import { execSync } from "node:child_process";
import { expect, test } from "@playwright/test";

test.use({ viewport: { width: 390, height: 844 } });

test("the board is a compact list at 390px", async ({ page }) => {
  await page.route("**/*", (route) => {
    const url = route.request().url();
    if (url.startsWith("http://127.0.0.1") || url.startsWith("http://localhost")) {
      return route.continue();
    }
    return route.abort();
  });
  await page.goto("/board");
  await expect(page.locator("table")).toBeHidden();
  await expect(page.locator("[data-card='2']")).toContainText("Bea");
  await expect(page.locator("[data-card='2']")).toContainText("Pitches 3d");
  await expect(page.locator("[data-card='2']")).toContainText("Rest");
  const scroll = await page.evaluate(() => ({
    width: document.documentElement.scrollWidth,
    client: document.documentElement.clientWidth,
  }));
  expect(scroll.width).toBeLessThanOrEqual(scroll.client);
  await page.locator("[data-card='2']").getByRole("button", { name: "Report" }).first().click();
  const small = await page
    .locator("a, button, input, label, select, textarea, summary, [role=button]")
    .evaluateAll((elements) =>
    elements
      .filter((element) => element.getClientRects().length > 0)
      .map((element) => {
        const box = element.getBoundingClientRect();
        return {
          text: (element.textContent ?? "").trim().slice(0, 40),
          width: box.width,
          height: box.height,
        };
      })
      .filter((box) => box.width < 44 || box.height < 44),
  );
  expect(small).toEqual([]);
  const shot =
    process.env.UPDATE_SCREENSHOTS === "1"
      ? new URL("../../docs/img/board-390.png", import.meta.url).pathname
      : new URL("../../test-results/board-390.png", import.meta.url).pathname;
  await page.screenshot({ path: shot, fullPage: true });
  const status = execSync("git status --porcelain -- docs/img/board-390.png", {
    cwd: new URL("../..", import.meta.url).pathname,
    encoding: "utf8",
  });
  expect(status).toBe("");
});

test("the scorecard does not scroll sideways at 390px", async ({ page }) => {
  await page.route("**/*", (route) => {
    const url = route.request().url();
    if (url.startsWith("http://127.0.0.1") || url.startsWith("http://localhost")) {
      return route.continue();
    }
    return route.abort();
  });
  await page.goto("/scorecard");
  const scroll = await page.evaluate(() => ({
    width: document.documentElement.scrollWidth,
    client: document.documentElement.clientWidth,
  }));
  expect(scroll.width).toBeLessThanOrEqual(scroll.client);
});
