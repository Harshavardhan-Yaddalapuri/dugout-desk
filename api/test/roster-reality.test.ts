import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { renderRoster, rosterFact, type Tri } from "../src/domain/roster.js";

describe("roster reality", () => {
  it("computes an IL return and marks it unconfirmed", () => {
    const text = renderRoster(
      rosterFact({
        personId: 1,
        name: "Ira",
        statusCode: "D10",
        fromDate: "2024-06-01",
        rosterType: "40Man",
      }),
    );
    expect(text).toContain("IL yes");
    expect(text).toContain("earliest return 2024-06-11");
    expect(text).toContain("computed, not confirmed");
  });

  it("shows an optioned arm and leaves options remaining unknown", () => {
    const fact = rosterFact({
      personId: 2,
      name: "Omar",
      statusCode: "RM",
      fromDate: "2024-06-01",
      rosterType: "minors",
    });
    expect(fact.optioned).toBe("yes");
    expect(fact.optionsRemaining).toBe("unknown");
    expect(renderRoster(fact)).toContain("options remaining unknown");
    expect(renderRoster(fact)).toContain("minors (level not confirmed)");
    expect(renderRoster(fact)).not.toContain("Triple-A");
    expect(renderRoster(fact)).toContain("recall eligibility: not confirmed");
    const triple = renderRoster(
      rosterFact({
        personId: 4,
        name: "Tara",
        statusCode: "RM",
        fromDate: "2024-06-01",
        rosterType: "Triple-A",
      }),
    );
    expect(triple).toContain("Triple-A recall candidate");
  });

  it("renders a stint with no status as unknown", () => {
    const text = renderRoster(
      rosterFact({
        personId: 3,
        name: "Ned",
        statusCode: null,
        fromDate: "2024-06-01",
        rosterType: "40Man",
      }),
    );
    expect(text).toContain("IL unknown");
    expect(text).toContain("option status unknown");
    expect(text).not.toMatch(/\beligible\b/);
  });

  it("never renders an unknown fact as eligible", () => {
    const values: Tri[] = ["yes", "no", "unknown"];
    fc.assert(
      fc.property(fc.constantFrom(...values), fc.constantFrom(...values), (il, optioned) => {
        const text = renderRoster({
          personId: 1,
          name: "Pat",
          il,
          earliestReturn: il === "yes" ? "2024-06-11" : null,
          optioned,
          optionsRemaining: "unknown",
          recallCandidate: "unknown",
          recallEligibility: "unknown",
          level: null,
        });
        return !/\beligible\b/.test(text);
      }),
      { numRuns: 50 },
    );
  });
});
