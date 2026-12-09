import { describe, expect, it } from "vitest";
import type { BoardPitcher } from "../src/rules/board.js";
import { traceAppearances } from "../src/rules/trace.js";

const pitcher: BoardPitcher = {
  personId: 2,
  name: "Bea",
  onActiveRoster: true,
  seasonAppearances: 1,
  appearances: [
    {
      id: 20,
      gamePk: 200,
      date: "2024-06-17",
      pitches: 10,
      battersFaced: 3,
      isStarter: false,
      startTimeUtc: "2024-06-17T23:00:00.000Z",
    },
  ],
};

describe("trace", () => {
  it("resolves a stored appearance and rejects an id that is not stored", () => {
    const hits = traceAppearances(pitcher, [20]);
    expect(hits[0]?.gamedayUrl).toBe("https://www.mlb.com/gameday/200");
    expect(hits[0]?.pitches).toBe(10);
    expect(hits[0]?.battersFaced).toBe(3);
    expect(() => traceAppearances(pitcher, [99])).toThrow(/appearance 99 is not stored/);
  });
});
