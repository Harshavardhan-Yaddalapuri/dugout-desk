import { describe, expect, it } from "vitest";
import type { BoardPitcher } from "../src/rules/board.js";
import { boardRows } from "../src/rules/board.js";
import { defaultRules } from "../src/rules/defaults.js";
import { parseCostQuery, projectUsage, rejectProposal } from "../src/rules/usage.js";

const date = "2024-06-18";

function arm(personId: number, name: string): BoardPitcher {
  return { personId, name, onActiveRoster: true, seasonAppearances: 0, appearances: [] };
}

describe("usage cost", () => {
  it("projects the rest days a 35-pitch outing produces", () => {
    // defaultRules: Down at 30 pitches yesterday, and Down at 50 pitches in 3 days.
    // 35 pitches on 2024-06-18, and no other appearance:
    // 2024-06-19 is Down because 35 is at least 30 yesterday.
    // 2024-06-20 is Available. 35 is inside the 3-day window and under 50, and it is not yesterday.
    // 2024-06-21 is Available. The gap is 3, so the outing is still inside 3 days and still under 50.
    // The hypothetical row stores 0 batters faced. A null batter count would mark the window incomplete.
    const days = projectUsage(
      { pitchers: [arm(1, "Ace")], rules: defaultRules },
      { personId: 1, pitches: 35, date },
    );
    expect(days.map((day) => [day.date, day.changed[0]?.after ?? "Available"])).toEqual([
      ["2024-06-19", "Down"],
      ["2024-06-20", "Available"],
      ["2024-06-21", "Available"],
    ]);
    expect(days[0]?.changed).toEqual([
      { personId: 1, name: "Ace", before: "Available", after: "Down" },
    ]);
  });

  it("matches a two-arm bullpen diff", () => {
    const pitchers = [arm(1, "Ace"), arm(2, "Bea")];
    const days = projectUsage(
      { pitchers, rules: defaultRules },
      { personId: 1, pitches: 35, date },
    );
    expect(days[0]).toMatchObject({
      before: { Available: 2, Limited: 0, Down: 0 },
      after: { Available: 1, Limited: 0, Down: 1 },
    });
    expect(days[0]?.changed.map((row) => row.personId)).toEqual([1]);
    expect(days[1]?.changed).toEqual([]);
    expect(days[2]?.changed).toEqual([]);
    expect(days[1]?.before).toEqual(days[1]?.after);
  });

  it("rejects pitches outside 1 to 120, a non-numeric count, an unknown arm, and a Down arm", () => {
    expect(parseCostQuery({ date, gamePk: "618", pitcher: "1", pitches: "0" }).ok).toBe(false);
    expect(parseCostQuery({ date, gamePk: "618", pitcher: "1", pitches: "121" }).ok).toBe(false);
    expect(parseCostQuery({ date, gamePk: "618", pitcher: "1", pitches: "ten" }).ok).toBe(false);
    const rows = boardRows([arm(1, "Ace"), arm(3, "Cy")], { date }, defaultRules);
    const down = boardRows(
      [
        arm(1, "Ace"),
        {
          ...arm(3, "Cy"),
          appearances: [
            {
              id: 1,
              gamePk: 1,
              date: "2024-06-17",
              pitches: 30,
              battersFaced: 4,
              isStarter: false,
            },
          ],
        },
      ],
      { date },
      defaultRules,
    );
    expect(rejectProposal(rows, 9)).toBe("unknown pitcher");
    expect(rejectProposal(down, 3)).toBe("pitcher is Down");
    expect(rejectProposal(down, 1)).toBeNull();
  });
});
