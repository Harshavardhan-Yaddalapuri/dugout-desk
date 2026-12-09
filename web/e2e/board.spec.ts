import { expect, test } from "@playwright/test";

test("fixed date lists pitchers in order with reasons and no zero for an empty row", async ({
  page,
}) => {
  await page.route("**/*", (route) => {
    const url = route.request().url();
    if (url.startsWith("http://127.0.0.1") || url.startsWith("http://localhost")) {
      return route.continue();
    }
    return route.abort();
  });
  await page.goto("/board");
  const ids = await page.locator("tbody tr").evaluateAll((rows) =>
    rows.map((row) => row.getAttribute("data-person")),
  );
  expect(ids).toEqual(["1", "7", "4", "2", "5", "3"]);
  await expect(page.getByRole("row", { name: /Bea/ })).toContainText("pitched yesterday");
  await expect(page.getByRole("row", { name: /Cy/ })).toContainText(
    "30 or more pitches yesterday",
  );
  const ace = page.locator("tbody tr[data-person='1']");
  await expect(ace).toContainText("no appearances in 7 days");
  await expect(ace).not.toContainText("0");
  await expect(page.getByRole("status")).toContainText("Affected: schedule");
  await expect(page.getByText("p2-board")).toBeVisible();
});
