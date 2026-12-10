import { expect, test } from "@playwright/test";

test("walk the desk", async ({ page }) => {
  test.setTimeout(90_000);
  await page.goto("/board");
  await expect(page.getByRole("heading", { name: "Bullpen 2024-06-18" })).toBeVisible();
  await page.waitForTimeout(12_000);
  await page.getByRole("button", { name: "10", exact: true }).first().click();
  await expect(page.getByRole("dialog")).toContainText("pitches");
  await page.waitForTimeout(12_000);
  await page.goto("/how");
  await expect(page.getByRole("heading", { name: "How this is computed" })).toBeVisible();
  await page.waitForTimeout(16_000);
  await page.goto("/matchup?date=2024-06-18&gamePk=618");
  await expect(page.getByRole("main")).toContainText("Down");
  await page.waitForTimeout(16_000);
});
