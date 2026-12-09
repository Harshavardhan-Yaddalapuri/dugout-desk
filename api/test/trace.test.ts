import { describe, expect, it } from "vitest";
import { loadBoard } from "../src/gameday/board.js";
import { boardRows } from "../src/rules/board.js";
import { defaultRules } from "../src/rules/defaults.js";
import { traceAppearances } from "../src/rules/trace.js";

const metrics = ["daysRest", "pitches3d", "pitches7d", "battersFaced3d", "battersFaced7d"] as const;

describe("trace", () => {
  it("resolves every computed appearance id to a stored appearance", () => {
    const board = loadBoard();
    const rows = boardRows(board.pitchers, { date: board.asOf }, defaultRules);
    for (const row of rows) {
      const pitcher = board.pitchers.find((item) => item.personId === row.personId);
      expect(pitcher).toBeDefined();
      if (!pitcher) {
        continue;
      }
      for (const metric of metrics) {
        const ids = row.appearanceIds[metric];
        const hits = traceAppearances(pitcher, ids);
        expect(hits).toHaveLength(ids.length);
        for (const hit of hits) {
          expect(hit.gamedayUrl).toBe(`https://www.mlb.com/gameday/${hit.gamePk}`);
          expect(hit.appUrl).toBe(`/game/${hit.gamePk}`);
          expect(pitcher.appearances.some((appearance) => appearance.id === hit.id)).toBe(true);
        }
      }
    }
  });
});
