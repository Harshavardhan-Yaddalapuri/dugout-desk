import { describe, expect, it } from "vitest";
import type { DatedSplitInput } from "../src/domain/plate.js";
import { matchupGrid, paConfidence, recommend } from "../src/matchup/grid.js";

function plate(
  batterId: number,
  pitchHand: "L" | "R",
  onBase: boolean,
  copies: number,
): DatedSplitInput[] {
  return Array.from({ length: copies }, () => ({
    batterId,
    pitcherId: 9,
    batSide: "R" as const,
    pitchHand,
    season: 2024,
    officialDate: "2024-06-01",
    onBase,
    countsInObp: true,
  }));
}

const plates = [
  ...plate(101, "R", true, 16),
  ...plate(101, "R", false, 24),
  ...plate(102, "L", true, 10),
  ...plate(103, "R", false, 5),
];

describe("matchup grid", () => {
  const grid = matchupGrid({
    date: "2024-06-18",
    gamePk: 618,
    relievers: [
      { personId: 2, name: "Bea", throws: "R", state: "Available" },
      { personId: 3, name: "Cy", throws: "L", state: "Down" },
      { personId: 5, name: "Eve", throws: "R", state: "Limited" },
    ],
    opponents: [
      { personId: 101, name: "Ivy" },
      { personId: 102, name: "Jo" },
      { personId: 103, name: "Kit" },
      { personId: 104, name: "No Data" },
    ],
    plates,
  });

  it("names the split row in the tooltip and leaves an empty pairing as no data", () => {
    const bea = grid.rows.find((row) => row.personId === 2);
    const ivy = bea?.cells[grid.hitters.findIndex((hitter) => hitter.personId === 101)];
    expect(ivy?.kind).toBe("estimate");
    if (ivy?.kind !== "estimate") {
      return;
    }
    expect(ivy.tooltip).toContain("Batter 101");
    expect(ivy.tooltip).toContain("vs R");
    expect(ivy.tooltip).toContain("window 2023-2025");
    expect(ivy.tooltip).toContain("40 PA");
    expect(ivy.tooltip).toContain("16 on base");
    expect(ivy.tooltip).toContain("raw 0.400");
    expect(ivy.tooltip).toContain("league mean");
    expect(ivy.tooltip).toContain("prior weight");
    const jo = bea?.cells[grid.hitters.findIndex((hitter) => hitter.personId === 102)];
    expect(jo).toEqual({ kind: "none", text: "no data" });
  });

  it("keeps a Down reliever on the grid and out of the recommendation", () => {
    expect(grid.rows.find((row) => row.name === "Cy")?.state).toBe("Down");
    const card = recommend(grid);
    expect(card.map((row) => row.name)).not.toContain("Cy");
    expect(card.map((row) => row.state)).not.toContain("Down");
    expect(card[0]?.mean).toBeLessThanOrEqual(card[1]?.mean ?? 1);
  });

  it("flags a low plate-appearance count", () => {
    expect(paConfidence(5)).toBe("low");
    expect(paConfidence(20)).toBe("medium");
    expect(paConfidence(99)).toBe("medium");
    expect(paConfidence(100)).toBe("high");
    const card = recommend(grid);
    expect(card.some((row) => row.lowConfidence)).toBe(true);
  });
});
