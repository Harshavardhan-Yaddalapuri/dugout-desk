import { expect, test } from "@playwright/test";

test("ops is hidden without the admin token", async ({ request }) => {
  expect((await request.get("/ops")).status()).toBe(404);
  const response = await request.get("/ops", {
    headers: { "x-admin-token": "desk-admin-test" },
  });
  expect(response.status()).toBe(200);
  const body = await response.text();
  expect(body).toContain("Errors");
  expect(body).toContain("Latency");
  expect(body).toContain("Ingest");
  expect(body).toContain("SLOs");
  expect(body).toContain("Funnel");
});

test("a valid request id is returned and a bad one is replaced", async ({ request }) => {
  const kept = await request.get("/board", { headers: { "x-request-id": "board-abc" } });
  expect(kept.headers()["x-request-id"]).toBe("board-abc");
  const replaced = await request.get("/board", { headers: { "x-request-id": "bad id" } });
  expect(replaced.headers()["x-request-id"]).not.toBe("bad id");
  expect(replaced.headers()["x-request-id"]?.length).toBeGreaterThan(8);
});
