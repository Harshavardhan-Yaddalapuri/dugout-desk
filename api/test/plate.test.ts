import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { DatedSplitInput } from "../src/domain/plate.js";
import { classifyEvent, listSplitLines } from "../src/domain/plate.js";
import { parsePlateAppearances } from "../src/ingest/parse.js";
import { repoRoot } from "../src/paths.js";

const classified = [
  ["single", true, true],
  ["walk", true, true],
  ["hit_by_pitch", true, true],
  ["sac_fly", false, true],
  ["sac_bunt", false, false],
  ["strikeout", false, true],
  ["field_error", false, true],
  ["intent_walk", true, true],
] as const;

function row(
  input: Pick<
    DatedSplitInput,
    | "batterId"
    | "pitcherId"
    | "batSide"
    | "pitchHand"
    | "season"
    | "officialDate"
    | "onBase"
    | "countsInObp"
  >,
): DatedSplitInput {
  return input;
}

const adaBoCal: DatedSplitInput[] = [
  row({
    batterId: 501,
    pitcherId: 10,
    batSide: "L",
    pitchHand: "R",
    season: 2024,
    officialDate: "2024-06-30",
    onBase: true,
    countsInObp: true,
  }),
  row({
    batterId: 501,
    pitcherId: 10,
    batSide: "L",
    pitchHand: "R",
    season: 2024,
    officialDate: "2024-06-30",
    onBase: true,
    countsInObp: true,
  }),
  row({
    batterId: 501,
    pitcherId: 10,
    batSide: "L",
    pitchHand: "R",
    season: 2024,
    officialDate: "2024-06-30",
    onBase: false,
    countsInObp: true,
  }),
  row({
    batterId: 501,
    pitcherId: 10,
    batSide: "L",
    pitchHand: "R",
    season: 2024,
    officialDate: "2024-06-30",
    onBase: false,
    countsInObp: false,
  }),
  row({
    batterId: 501,
    pitcherId: 12,
    batSide: "R",
    pitchHand: "L",
    season: 2024,
    officialDate: "2024-06-30",
    onBase: true,
    countsInObp: true,
  }),
  row({
    batterId: 502,
    pitcherId: 12,
    batSide: "R",
    pitchHand: "L",
    season: 2024,
    officialDate: "2024-06-30",
    onBase: false,
    countsInObp: true,
  }),
  row({
    batterId: 502,
    pitcherId: 12,
    batSide: "R",
    pitchHand: "L",
    season: 2024,
    officialDate: "2024-06-30",
    onBase: true,
    countsInObp: true,
  }),
  row({
    batterId: 504,
    pitcherId: 503,
    batSide: "L",
    pitchHand: "L",
    season: 2024,
    officialDate: "2024-06-30",
    onBase: true,
    countsInObp: true,
  }),
  row({
    batterId: 504,
    pitcherId: 503,
    batSide: "L",
    pitchHand: "L",
    season: 2024,
    officialDate: "2024-06-30",
    onBase: false,
    countsInObp: true,
  }),
  row({
    batterId: 505,
    pitcherId: 503,
    batSide: "R",
    pitchHand: "L",
    season: 2024,
    officialDate: "2024-06-30",
    onBase: false,
    countsInObp: true,
  }),
  row({
    batterId: 501,
    pitcherId: 10,
    batSide: "L",
    pitchHand: "R",
    season: 2025,
    officialDate: "2025-04-01",
    onBase: true,
    countsInObp: true,
  }),
];

describe("plate appearance class", () => {
  it("counts hits, walks, and hit by pitch, and leaves a sacrifice bunt out", () => {
    for (const [eventType, onBase, countsInObp] of classified) {
      expect(classifyEvent(eventType), eventType).toEqual({ onBase, countsInObp });
    }
    expect(classifyEvent("mystery")).toBeNull();
  });
});

describe("named player splits", () => {
  it("matches the hand count for Ada, Bo, and Cal by season and window", () => {
    const hitter = listSplitLines(adaBoCal, { personIds: [501, 502], role: "hitter" });
    const pitcher = listSplitLines(adaBoCal, { personIds: [503], role: "pitcher" });
    expect([...hitter, ...pitcher]).toEqual([
      { personId: 501, role: "hitter", versus: "L", season: 2024, pa: 1, onBase: 1 },
      { personId: 501, role: "hitter", versus: "L", season: "window", pa: 1, onBase: 1 },
      { personId: 501, role: "hitter", versus: "R", season: 2024, pa: 3, onBase: 2 },
      { personId: 501, role: "hitter", versus: "R", season: 2025, pa: 1, onBase: 1 },
      { personId: 501, role: "hitter", versus: "R", season: "window", pa: 4, onBase: 3 },
      { personId: 502, role: "hitter", versus: "L", season: 2024, pa: 2, onBase: 1 },
      { personId: 502, role: "hitter", versus: "L", season: "window", pa: 2, onBase: 1 },
      { personId: 503, role: "pitcher", versus: "L", season: 2024, pa: 2, onBase: 1 },
      { personId: 503, role: "pitcher", versus: "L", season: "window", pa: 2, onBase: 1 },
      { personId: 503, role: "pitcher", versus: "R", season: 2024, pa: 1, onBase: 0 },
      { personId: 503, role: "pitcher", versus: "R", season: "window", pa: 1, onBase: 0 },
    ]);
  });

  it("drops a plate appearance on the as-of date", () => {
    const lines = listSplitLines(adaBoCal, {
      personIds: [501],
      role: "hitter",
      beforeDate: "2025-04-01",
    });
    expect(lines).toEqual([
      { personId: 501, role: "hitter", versus: "L", season: 2024, pa: 1, onBase: 1 },
      { personId: 501, role: "hitter", versus: "L", season: "window", pa: 1, onBase: 1 },
      { personId: 501, role: "hitter", versus: "R", season: 2024, pa: 3, onBase: 2 },
      { personId: 501, role: "hitter", versus: "R", season: "window", pa: 3, onBase: 2 },
    ]);
  });
});

describe("fixture feed plate appearances", () => {
  it("records the side Ada batted, including both sides for the switch hitter", () => {
    const body = readFileSync(path.join(repoRoot(), "fixtures/ingest/feed-1001.json"));
    const plays = parsePlateAppearances(new Uint8Array(body));
    expect(plays.map((play) => play.batSide)).toEqual([
      "L",
      "L",
      "L",
      "L",
      "R",
      "R",
      "R",
      "L",
      "L",
      "R",
    ]);
    expect(plays.find((play) => play.atBatIndex === 4)).toMatchObject({
      eventType: "sac_bunt",
      onBase: false,
      countsInObp: false,
    });
    expect(plays.find((play) => play.atBatIndex === 7)).toMatchObject({
      batterId: 502,
      eventType: "intent_walk",
      onBase: true,
      countsInObp: true,
    });
    expect(plays.find((play) => play.atBatIndex === 6)).toMatchObject({
      eventType: "field_error",
      onBase: false,
      countsInObp: true,
    });
  });
});
