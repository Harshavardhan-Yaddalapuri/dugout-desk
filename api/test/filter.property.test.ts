import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  eventMatches,
  plateAppearances,
  type SplitEvent,
  type SplitFilter,
} from "../src/domain/filter.js";

const eventArb = fc.record({
  season: fc.constantFrom(2023, 2024, 2025),
  isPa: fc.boolean(),
  batterId: fc.constantFrom("a", "b", "c"),
  pitcherId: fc.constantFrom("p", "q"),
  batHand: fc.constantFrom("L" as const, "R" as const, null),
  pitHand: fc.constantFrom("L" as const, "R" as const, null),
  basesState: fc.integer({ min: 0, max: 7 }),
  outs: fc.integer({ min: 0, max: 2 }),
  inning: fc.integer({ min: 1, max: 9 }),
  half: fc.constantFrom(0 as const, 1 as const),
  parkId: fc.constantFrom("ANA01", "BOS07"),
  homeTeam: fc.constantFrom("ANA", "BOS"),
  awayTeam: fc.constantFrom("OAK", "NYA"),
});

function baseFilter(events: SplitEvent[]): SplitFilter {
  const seasons = [...new Set(events.map((event) => event.season))];
  return {
    role: "BATTER",
    subject: { kind: "league" },
    seasons: seasons.length > 0 ? seasons : [2023],
    batterHand: null,
    pitcherHand: null,
    basesState: null,
    outs: null,
    inningFrom: null,
    inningTo: null,
    homeAway: null,
    parkId: null,
  };
}

describe("split filters", () => {
  it("never increases plate appearances when a filter is added", () => {
    fc.assert(
      fc.property(
        fc.array(eventArb, { maxLength: 40 }),
        fc.constantFrom("L" as const, "R" as const),
        fc.constantFrom(
          "EMPTY" as const,
          "RISP" as const,
          "LOADED" as const,
          "FIRST" as const,
        ),
        fc.integer({ min: 0, max: 2 }),
        fc.constantFrom("HOME" as const, "AWAY" as const),
        fc.constantFrom("ANA01", "BOS07"),
        (events, hand, bases, out, homeAway, parkId) => {
          const open = baseFilter(events);
          const narrower: SplitFilter[] = [
            { ...open, batterHand: hand },
            { ...open, pitcherHand: hand },
            { ...open, basesState: bases },
            { ...open, outs: [out] },
            { ...open, inningFrom: 5 },
            { ...open, homeAway },
            { ...open, parkId },
            { ...open, subject: { kind: "player", id: "a" } },
            { ...open, role: "PITCHER", subject: { kind: "team", id: "ANA" } },
          ];
          const baseline = plateAppearances(events, open);
          for (const filter of narrower) {
            expect(plateAppearances(events, filter)).toBeLessThanOrEqual(
              baseline,
            );
          }
        },
      ),
      { numRuns: 50 },
    );
  });

  it("treats RISP as second or third", () => {
    const event: SplitEvent = {
      season: 2023,
      isPa: true,
      batterId: "a",
      pitcherId: "p",
      batHand: "R",
      pitHand: "R",
      basesState: 2,
      outs: 0,
      inning: 1,
      half: 0,
      parkId: "ANA01",
      homeTeam: "ANA",
      awayTeam: "OAK",
    };
    const filter = { ...baseFilter([event]), basesState: "RISP" as const };
    expect(eventMatches(event, filter)).toBe(true);
    expect(eventMatches({ ...event, basesState: 1 }, filter)).toBe(false);
  });
});
