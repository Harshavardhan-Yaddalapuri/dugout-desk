import { describe, expect, it } from "vitest";
import { GAMES_ROW_CAP, MAX_QUERY_COST, MAX_QUERY_DEPTH } from "../src/config.js";
import { capLimit, measureQuery, rejectOversizedQuery } from "../src/graphql/guards.js";
import { schema } from "../src/graphql/schema.js";
import { defaultFixturesDir } from "../src/paths.js";
import { FixtureRepository } from "../src/repository/fixture.js";
import { buildYoga } from "../src/server.js";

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
    expect(() => capLimit("games", GAMES_ROW_CAP + 1)).toThrow(
      expect.objectContaining({ extensions: { code: "ROW_CAP_EXCEEDED" } }),
    );
    expect(capLimit("games", 10)).toBe(10);
  });

  it("has no mutation type", () => {
    expect(schema.getMutationType()).toBeUndefined();
    expect(Object.keys(schema.getQueryType()?.getFields() ?? {}).sort()).toEqual([
      "dataVersion",
      "game",
      "games",
      "health",
      "teams",
    ]);
  });

  it("returns the cost error from the yoga plugin", async () => {
    const yoga = buildYoga(new FixtureRepository(defaultFixturesDir()));
    const fields = Array.from(
      { length: MAX_QUERY_COST + 1 },
      (_, index) => `a${index}: __typename`,
    ).join(" ");
    const response = await yoga.fetch("http://127.0.0.1/graphql", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ query: `{ ${fields} }` }),
    });
    const body = (await response.json()) as {
      errors?: { extensions?: { code?: string } }[];
    };
    expect(body.errors?.[0]?.extensions?.code).toBe("QUERY_COST_EXCEEDED");
  });
});
