import { execSync } from "node:child_process";
import { expect, test } from "@playwright/test";

test("the card is one letter page and nothing overflows", async ({ page }) => {
  await page.goto("/card?date=2024-06-18&gamePk=618");
  await page.setViewportSize({ width: 816, height: 1056 });
  await expect(page.getByRole("main")).toContainText("Data: MLB Stats API. © MLB");
  await expect(page.getByText("small sample").first()).toBeVisible();
  const overflow = await page.locator("body *").evaluateAll((elements) =>
    elements
      .filter((element) => {
        const box = element.getBoundingClientRect();
        if (box.width < 2 || box.height < 2) {
          return false;
        }
        return box.right > 816 || box.bottom > 1056 || box.left < 0 || box.top < 0;
      })
      .map((element) => {
        const box = element.getBoundingClientRect();
        return `${element.tagName} ${box.left.toFixed(0)},${box.top.toFixed(0)} ${box.right.toFixed(0)}x${box.bottom.toFixed(0)} ${(element.textContent ?? "").trim().slice(0, 40)}`;
      }),
  );
  expect(overflow).toEqual([]);
  const pdf = await page.pdf({ format: "Letter", printBackground: true });
  const pages = pdf.toString("latin1").match(/\/Type\s*\/Page(?!s)/g) ?? [];
  expect(pages).toHaveLength(1);
  const shot =
    process.env.UPDATE_SCREENSHOTS === "1"
      ? new URL("../../docs/img/card-letter.png", import.meta.url).pathname
      : new URL("../../test-results/card-letter.png", import.meta.url).pathname;
  await page.screenshot({ path: shot, clip: { x: 0, y: 0, width: 816, height: 1056 } });
  const status = execSync("git status --porcelain -- docs/img/card-letter.png", {
    cwd: new URL("../..", import.meta.url).pathname,
    encoding: "utf8",
  });
  expect(status).toBe("");
});
