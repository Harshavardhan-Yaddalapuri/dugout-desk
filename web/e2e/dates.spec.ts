import { expect, test } from "@playwright/test";

const bad = ["2024-02-31", "2024-13-40", "2023-02-29", "", "nope"];

function urls(date: string): string[] {
  return [
    `/?date=${date}`,
    `/board?date=${date}`,
    `/matchup?date=${date}&gamePk=618`,
    `/card?date=${date}&gamePk=618`,
    `/cost?date=${date}&gamePk=618&pitcher=1&pitches=15`,
    `/roster?date=${date}`,
  ];
}

test("an impossible date is 400 on every dated route", async ({ request }) => {
  for (const date of bad) {
    for (const url of urls(date)) {
      const response = await request.get(url);
      expect(response.status(), url).toBe(400);
    }
  }
});
