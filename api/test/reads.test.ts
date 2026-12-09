import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { defaultFixturesDir, repoRoot } from "../src/paths.js";
import { FixtureRepository } from "../src/repository/fixture.js";
import { buildYoga } from "../src/server.js";
import { assertSampleReads } from "./sample-reads.js";

describe("fixture repository", () => {
  const repo = new FixtureRepository(defaultFixturesDir());

  it("answers the sample reads", async () => {
    await assertSampleReads(repo);
  });

  it("reports the sample data version", async () => {
    expect(await repo.dataVersion()).toBe("p0-sample");
    expect(await repo.ping()).toBe("ok");
  });
});

describe("graphql reads", () => {
  const yoga = buildYoga(new FixtureRepository(defaultFixturesDir()));

  async function query(source: string) {
    const response = await yoga.fetch("http://127.0.0.1/graphql", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ query: source }),
    });
    return (await response.json()) as {
      data?: Record<string, unknown>;
      errors?: { message: string; extensions?: { code?: string } }[];
    };
  }

  it("returns health, teams, one game, and the doubleheader date", async () => {
    const result = await query(`{
      health { status dataVersion }
      dataVersion
      teams { abbreviation }
      game(gamePk: 1001) { gamePk doubleheaderFlag homeTeam { abbreviation } }
      games(date: "2024-06-30") { gamePk }
    }`);
    expect(result.errors).toBeUndefined();
    expect(result.data).toEqual({
      health: { status: "ok", dataVersion: "p0-sample" },
      dataVersion: "p0-sample",
      teams: [{ abbreviation: "HOM" }, { abbreviation: "AWY" }],
      game: { gamePk: 1001, doubleheaderFlag: "Y", homeTeam: { abbreviation: "HOM" } },
      games: [{ gamePk: 1001 }, { gamePk: 1002 }],
    });
  });

  it("rejects a date that is not YYYY-MM-DD", async () => {
    const result = await query('{ games(date: "nope") { gamePk } }');
    expect(result.errors?.[0]?.extensions?.code).toBe("BAD_INPUT");
  });

  it("rejects a calendar-invalid or out-of-window date", async () => {
    const invalid = await query('{ games(date: "2024-13-40") { gamePk } }');
    const early = await query('{ games(date: "2022-06-01") { gamePk } }');
    expect(invalid.errors?.[0]?.extensions?.code).toBe("BAD_INPUT");
    expect(early.errors?.[0]?.extensions?.code).toBe("BAD_INPUT");
  });
});

describe("data mode", () => {
  it("treats an empty DATA_MODE as fixtures", async () => {
    const { createRepository } = await import("../src/repository/create.js");
    const repo = createRepository({ DATA_MODE: "", FIXTURES_DIR: defaultFixturesDir() });
    expect(await repo.dataVersion()).toBe("p0-sample");
  });
});

describe("frozen sdl", () => {
  it("matches codegen output", () => {
    const root = repoRoot();
    const sdlPath = path.join(root, "api", "schema.graphql");
    const typesPath = path.join(root, "api", "src", "generated", "graphql.ts");
    const beforeSdl = readFileSync(sdlPath, "utf8");
    const beforeTypes = readFileSync(typesPath, "utf8");
    execFileSync("tsx", ["src/cli/codegen.ts"], { cwd: path.join(root, "api") });
    expect(readFileSync(sdlPath, "utf8")).toBe(beforeSdl);
    expect(readFileSync(typesPath, "utf8")).toBe(beforeTypes);
  });
});
