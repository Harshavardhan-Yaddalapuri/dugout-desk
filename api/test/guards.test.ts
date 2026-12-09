import { describe, expect, it } from "vitest";
import {
  MAX_QUERY_COST,
  MAX_QUERY_DEPTH,
  SEARCH_ROW_CAP,
} from "../src/config.js";
import {
  capLimit,
  measureQuery,
  rejectOversizedQuery,
} from "../src/graphql/guards.js";
import { schema } from "../src/graphql/schema.js";

describe("query guards", () => {
  it("rejects a query deeper than the limit", () => {
    const nested = `${"{ a ".repeat(MAX_QUERY_DEPTH + 1)} ${"} ".repeat(MAX_QUERY_DEPTH + 1)}`;
    const rejection = rejectOversizedQuery(nested);
    expect(rejection?.extensions.code).toBe("QUERY_DEPTH_EXCEEDED");
    expect(measureQuery("{ a { b } }").depth).toBe(2);
  });

  it("rejects a query whose field cost exceeds the limit", () => {
    const fields = Array.from(
      { length: MAX_QUERY_COST + 1 },
      (_, index) => `a${index}: __typename`,
    ).join(" ");
    const rejection = rejectOversizedQuery(`{ ${fields} }`);
    expect(rejection?.extensions.code).toBe("QUERY_COST_EXCEEDED");
  });

  it("rejects a limit above the row cap", () => {
    expect(() => capLimit("search", SEARCH_ROW_CAP + 1)).toThrow(
      expect.objectContaining({ extensions: { code: "ROW_CAP_EXCEEDED" } }),
    );
    expect(capLimit("search", 10)).toBe(10);
  });

  it("has no mutation type", () => {
    expect(schema.getMutationType()).toBeUndefined();
    const names = Object.keys(schema.getQueryType()?.getFields() ?? {});
    expect(names).toEqual(
      expect.arrayContaining([
        "seasons",
        "player",
        "searchPlayers",
        "splits",
        "leaderboard",
        "games",
        "runExpectancy",
      ]),
    );
    expect(names).not.toContain("matchup");
    expect(names).not.toContain("bullpenBoard");
  });
});
