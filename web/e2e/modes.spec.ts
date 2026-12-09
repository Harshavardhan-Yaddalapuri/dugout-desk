import { expect, test } from "@playwright/test";

function comparable(html: string): string {
  const start = html.indexOf("<main>");
  const end = html.indexOf("</main>");
  return html
    .slice(start, end)
    .replace(/generated [^<]+/g, "generated STAMP")
    .replace(/Data is [\d,]+ hours[^<.]*/, "Data is AGE");
}

test("fixture mode and postgres mode render the same desk card", async ({ request }) => {
  for (const path of ["/board", "/?date=2024-07-02"]) {
    const postgres = await request.get(`http://127.0.0.1:3000${path}`);
    const fixtures = await request.get(`http://127.0.0.1:3001${path}`);
    expect(postgres.status()).toBe(200);
    expect(fixtures.status()).toBe(200);
    const postgresHtml = await postgres.text();
    const fixturesHtml = await fixtures.text();
    expect(comparable(fixturesHtml)).toBe(comparable(postgresHtml));
  }
  const board = await (await request.get("http://127.0.0.1:3001/board")).text();
  const ids = [...board.matchAll(/data-person="(\d+)"/g)].map((match) => match[1]);
  expect(ids).toEqual(["1", "7", "4", "2", "5", "3"]);
  const header = await (await request.get("http://127.0.0.1:3001/?date=2024-07-02")).text();
  expect(header).toContain("Doubleheader");
  expect(header).toContain("8101");
  expect(header).toContain("8102");
});
