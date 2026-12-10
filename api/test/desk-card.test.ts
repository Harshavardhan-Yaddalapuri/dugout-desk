import { describe, expect, it } from "vitest";
import { sharedPool } from "../src/db/pool.js";
import { createRepository } from "../src/repository/create.js";

describe("desk fixture mode", () => {
  it("serves the same card the seed loader builds", async () => {
    const repo = createRepository({ DATA_MODE: "fixtures" });
    expect(await repo.dataVersion()).toBe("p2-board");
    const games = await repo.listGamesByDate("2024-07-02");
    expect(games.map((game) => game.gamePk)).toEqual([8101, 8102]);
    const stints = await repo.listRosterStints(1, "2024-06-18");
    expect(stints.map((stint) => stint.personId)).toEqual([1, 2, 3, 4, 5, 6, 7, 80, 81, 82]);
    const early = await repo.listPersonAppearances([2], "2024-06-01");
    expect(early.some((row) => row.id === 21)).toBe(false);
    const later = await repo.listPersonAppearances([2], "2024-06-18");
    expect(later.some((row) => row.battersFaced === null)).toBe(true);
  });
});

describe("shared pool", () => {
  it("returns one pool per connection string", () => {
    const url = "postgresql://dugout:dugout@127.0.0.1:5432/dugout?application_name=desk-pool";
    expect(sharedPool(url)).toBe(sharedPool(url));
  });
});
