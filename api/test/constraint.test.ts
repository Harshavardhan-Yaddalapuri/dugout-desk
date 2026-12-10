import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  type AvailabilityState,
  type EngineAppearance,
  evaluateAvailability,
} from "../src/rules/availability.js";
import { boardRows } from "../src/rules/board.js";
import {
  type ConstraintKind,
  constraintLabel,
  type PitcherConstraint,
  parseConstraints,
  withConstraints,
} from "../src/rules/constraint.js";
import { defaultRules } from "../src/rules/defaults.js";

const asOf = { date: "2024-06-18" };

function appearance(pitches: number, date = "2024-06-17"): EngineAppearance {
  return { id: 1, gamePk: 1, date, pitches, battersFaced: 1, isStarter: false };
}

function constraint(overrides: Partial<PitcherConstraint> = {}): PitcherConstraint {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    personId: 1,
    kind: "pitch_cap",
    value: 25,
    windowDays: 1,
    startsOn: "2024-06-01",
    endsOn: null,
    reason: "rehab",
    source: "synthetic",
    ...overrides,
  };
}

const rank: Record<AvailabilityState, number> = { Available: 0, Limited: 1, Down: 2 };

describe("pitcher constraints", () => {
  it("keeps a pitch cap as Limited when the arm is under it", () => {
    const before = evaluateAvailability([appearance(10)], asOf, defaultRules);
    const after = withConstraints(before, [constraint()], [appearance(10)], asOf);
    expect(after.state).toBe("Limited");
    expect(after.reasons[0]).toBe("pitched yesterday");
    expect(after.reasons[1]).toBe("pitch cap 25 (rehab, from 2024-06-01)");
  });

  it("does not put a pitch cap first when the arm is already Down", () => {
    const rows = [appearance(30)];
    const before = evaluateAvailability(rows, asOf, defaultRules);
    const after = withConstraints(before, [constraint({ value: 100 })], rows, asOf);
    expect(before.state).toBe("Down");
    expect(after.state).toBe("Down");
    expect(after.reasons[0]).toBe("30 or more pitches yesterday");
    expect(after.reasons.some((reason) => reason.startsWith("pitch cap 100"))).toBe(true);
  });

  it("makes a pitch cap Down when the window already reaches it", () => {
    const rows = [appearance(25)];
    const before = evaluateAvailability(rows, asOf, defaultRules);
    const after = withConstraints(before, [constraint()], rows, asOf);
    expect(before.state).not.toBe("Down");
    expect(after.state).toBe("Down");
    expect(after.reasons[0]).toContain("pitch cap 25");
  });

  it("ignores a cap that has not started or has ended", () => {
    const rows = [appearance(10)];
    const before = evaluateAvailability(rows, asOf, defaultRules);
    const future = withConstraints(before, [constraint({ startsOn: "2024-06-19" })], rows, asOf);
    const expired = withConstraints(before, [constraint({ endsOn: "2024-06-17" })], rows, asOf);
    expect(future).toEqual(before);
    expect(expired).toEqual(before);
  });

  it("makes no back-to-back Down only after an appearance yesterday", () => {
    const worked = [appearance(10)];
    const rested: EngineAppearance[] = [];
    const rule = constraint({ kind: "no_back_to_back", value: null, windowDays: null });
    const afterWork = withConstraints(
      evaluateAvailability(worked, asOf, defaultRules),
      [rule],
      worked,
      asOf,
    );
    const afterRest = withConstraints(
      evaluateAvailability(rested, asOf, defaultRules),
      [rule],
      rested,
      asOf,
    );
    expect(afterWork.state).toBe("Down");
    expect(afterWork.reasons[0]).toBe("no back-to-back (rehab, from 2024-06-01)");
    expect(afterRest.state).toBe("Available");
    expect(afterRest.reasons).toEqual([]);
  });

  it("binds max appearances only when the window is full", () => {
    const rows = [appearance(5, "2024-06-16")];
    const rule = constraint({ kind: "max_appearances_in_days", value: 1, windowDays: 3 });
    const full = withConstraints(
      evaluateAvailability(rows, asOf, defaultRules),
      [rule],
      rows,
      asOf,
    );
    const open = withConstraints(evaluateAvailability([], asOf, defaultRules), [rule], [], asOf);
    expect(full.state).toBe("Down");
    expect(full.reasons[0]).toBe("max 1 appearances in 3 days (rehab, from 2024-06-01)");
    expect(open.state).toBe("Available");
  });

  it("never makes a verdict more available", () => {
    const kinds: ConstraintKind[] = ["pitch_cap", "no_back_to_back", "max_appearances_in_days"];
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 40 }),
        fc.integer({ min: 1, max: 40 }),
        fc.constantFrom(...kinds),
        fc.boolean(),
        (pitches, value, kind, active) => {
          const rows = [appearance(pitches)];
          const before = evaluateAvailability(rows, asOf, defaultRules);
          const row = constraint({
            kind,
            value,
            windowDays: 1,
            startsOn: active ? "2024-06-01" : "2024-07-01",
          });
          const after = withConstraints(before, [row], rows, asOf);
          return rank[after.state] >= rank[before.state];
        },
      ),
      { numRuns: 100 },
    );
  });

  it("changes one pitcher's verdict and leaves the other", () => {
    const pitchers = [arm(1, "Ace"), arm(2, "Bea")];
    const plain = boardRows(pitchers, asOf, defaultRules);
    const capped = boardRows(pitchers, asOf, defaultRules, {
      constraints: [constraint({ personId: 1 })],
    });
    const changed = [1, 2].filter((id) => {
      const left = plain.find((row) => row.personId === id);
      const right = capped.find((row) => row.personId === id);
      return left?.state !== right?.state || left?.reasons.join("|") !== right?.reasons.join("|");
    });
    expect(changed).toEqual([1]);
    expect(capped.find((row) => row.personId === 1)?.state).toBe("Limited");
    expect(capped.find((row) => row.personId === 1)?.reasons[0]).toBe(
      constraintLabel(constraint()),
    );
    expect(capped.find((row) => row.personId === 2)).toEqual(
      plain.find((row) => row.personId === 2),
    );
  });

  it("rejects an unknown kind", () => {
    expect(() => parseConstraints([{ kind: "pitch_limit" }])).toThrow(/unknown kind/);
  });
});

function arm(personId: number, name: string) {
  return {
    personId,
    name,
    onActiveRoster: true,
    seasonAppearances: 0,
    appearances: [],
  };
}
