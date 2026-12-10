import http from "node:http";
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
  const note = `<b>wrong-${Date.now()}</b>`;
  await pitch.getByLabel("Note").fill(note);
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
  await expect(page.getByText(note)).toBeVisible();
  const html = await page.content();
  expect(html).toContain(note.replaceAll("<", "&lt;").replaceAll(">", "&gt;"));
  expect(html).not.toContain(note);
});

test("a short content-length does not accept the extra bytes", async () => {
  const payload = JSON.stringify({ cellPath: "2024-06-18/2/pitches3d", note: "smuggled" });
  const result = await new Promise<{ status: number; body: string }>((resolve, reject) => {
    const req = http.request(
      {
        hostname: "127.0.0.1",
        port: 3000,
        path: "/api/report",
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: "http://127.0.0.1:3000",
          host: "127.0.0.1:3000",
          "content-length": "2",
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (chunk: Buffer) => chunks.push(chunk));
        res.on("end", () => {
          resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString("utf8") });
        });
      },
    );
    req.on("error", reject);
    req.end(payload);
  });
  expect(result.status).toBe(400);
  expect(result.body).not.toContain("smuggled");
  if (result.body.length > 0) {
    expect(result.body).toContain("error");
  }
});
