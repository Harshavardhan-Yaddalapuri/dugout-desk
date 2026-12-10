import { clearNightly, forceFailedNightly, REFRESH_FAILED } from "@dugout-desk/api/ops";
import { expect, test } from "@playwright/test";

test("a failed nightly refresh shows the failing banner", async ({ page }) => {
  const databaseUrl =
    process.env.DATABASE_URL ?? "postgresql://dugout:dugout@127.0.0.1:5432/dugout";
  const forced = await forceFailedNightly(databaseUrl);
  try {
    expect(forced.openRules).toContain(REFRESH_FAILED);
    await page.goto("/board");
    await expect(page.getByRole("status")).toContainText(
      "data last refreshed 2024-06-18 11:00 ET, refresh failing",
    );
  } finally {
    await clearNightly(databaseUrl, forced.runId);
  }
  await page.goto("/board");
  await expect(page.getByRole("status")).toContainText("data may be stale");
});
