import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { GRID_FIELDS } from "../src/matchup/grid.js";
import { repoRoot } from "../src/paths.js";
import { BOARD_FIELDS } from "../src/rules/board.js";
import { defaultRules, parseRules } from "../src/rules/defaults.js";
import { howText } from "../src/rules/how.js";

describe("how this is computed", () => {
  it("names every board field and every defined glossary term", () => {
    const text = howText(defaultRules).toLowerCase();
    for (const field of [...BOARD_FIELDS, ...GRID_FIELDS]) {
      expect(text, field).toContain(field.toLowerCase());
    }
    expect(text).toContain("not enough outings");
    expect(text).toContain("primary fastball");
    expect(text).toContain("low under 20");
    expect(text).toContain("medium from 20 to 99");
    expect(text).toContain("high at 100");
    const glossary = readFileSync(path.join(repoRoot(), "docs/glossary.md"), "utf8");
    const words = glossary
      .split("\n")
      .filter((line) => line.startsWith("| ") && !line.includes("---") && !line.includes("Word"))
      .map((line) => line.split("|")[1]?.trim() ?? "")
      .filter((word) => word.length > 0);
    expect(words.length).toBeGreaterThan(10);
    for (const word of words) {
      expect(text).toContain(word.toLowerCase());
    }
  });

  it("states the medium confidence band from the live rules", () => {
    const text = howText(defaultRules);
    expect(text).toContain("medium is 5 to 14");
    const shifted = howText(parseRules({ ...defaultRules, confidenceHighAt: 20 }));
    expect(shifted).toContain("medium is 5 to 19");
    expect(shifted).not.toContain("medium is 5 to 14");
  });

  it("changes the 7-day pitch cutoff when the rules change", () => {
    const text = howText(parseRules({ ...defaultRules, limitedPitches7d: 80 }));
    expect(text).toContain("80 or more pitches in 7 days");
    expect(text).not.toContain("75 or more pitches in 7 days");
  });
});
