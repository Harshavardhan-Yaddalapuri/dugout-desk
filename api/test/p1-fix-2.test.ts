import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { parseDataset, readDataset } from "../src/fixtures/dataset.js";
import { ingestDate } from "../src/ingest/date.js";
import { checkDataset } from "../src/integrity/check.js";
import type { CacheStore, HttpTransport } from "../src/mlb/client.js";
import { MlbClient } from "../src/mlb/client.js";
import { defaultFixturesDir, repoRoot } from "../src/paths.js";

describe("negative count messages", () => {
  it("names batters faced, runs, and earned runs on their own", () => {
    const data = parseDataset({
      dataVersion: "t",
      teams: [
        { id: 1, abbreviation: "HOM", league: "AL", division: "ALE" },
        { id: 2, abbreviation: "AWY", league: "AL", division: "ALE" },
      ],
      people: [
        {
          id: 10,
          fullName: "Home Starter",
          bats: "R",
          throws: "R",
          primaryPosition: "P",
          debut: null,
        },
      ],
      games: [
        {
          gamePk: 1,
          officialDate: "2024-06-30",
          season: 2024,
          gameType: "R",
          homeTeamId: 1,
          awayTeamId: 2,
          startTimeUtc: null,
          venueId: null,
          venueName: null,
          homeProbableId: null,
          awayProbableId: null,
          status: "Final",
          doubleheaderFlag: "N",
          resumedFromPk: null,
        },
      ],
      appearances: [
        {
          id: 1,
          gamePk: 1,
          personId: 10,
          teamId: 1,
          sequence: 1,
          isStarter: true,
          innings: "1.0",
          battersFaced: -2,
          pitches: 10,
          runs: -1,
          earnedRuns: -3,
        },
      ],
      rosterStints: [],
      pitches: [],
    });
    const details = checkDataset(data).map((row) => row.detail);
    expect(details).toContain("negative batters faced");
    expect(details).toContain("negative runs");
    expect(details).toContain("negative earned runs");
    expect(details).not.toContain("negative pitch count");
  });
});

describe("option state on a read roster", () => {
  it("derives option state from the stored status code", () => {
    const stints = readDataset(defaultFixturesDir()).rosterStints;
    expect(stints[0]).toMatchObject({ optionState: "unknown" });
    const active = parseDataset({
      dataVersion: "t",
      teams: [{ id: 1, abbreviation: "HOM", league: "AL", division: "ALE" }],
      people: [
        {
          id: 10,
          fullName: "Home Starter",
          bats: null,
          throws: null,
          primaryPosition: "P",
          debut: null,
        },
      ],
      games: [],
      appearances: [],
      rosterStints: [
        {
          id: 1,
          personId: 10,
          teamId: 1,
          fromDate: "2024-04-01",
          toDate: null,
          rosterType: "active",
          position: "P",
          statusCode: "A",
          statusDescription: "Active",
        },
      ],
      pitches: [],
    });
    expect(active.rosterStints[0]?.optionState).toBe("active");
  });
});

describe("missing boxscore", () => {
  it("skips that game and still writes the games whose boxscore is cached", async () => {
    const dir = path.join(repoRoot(), "fixtures", "ingest");
    const bodies = new Map<string, Uint8Array>([
      [
        "https://statsapi.mlb.com/api/v1/schedule?sportId=1&date=2024-06-30",
        new Uint8Array(readFileSync(path.join(dir, "schedule-2024-06-30.json"))),
      ],
      [
        "https://statsapi.mlb.com/api/v1/game/1001/boxscore",
        new Uint8Array(readFileSync(path.join(dir, "boxscore-1001.json"))),
      ],
      [
        "https://statsapi.mlb.com/api/v1.1/game/1001/feed/live",
        new Uint8Array(readFileSync(path.join(dir, "feed-1001.json"))),
      ],
    ]);
    const cache: CacheStore = {
      async get(url) {
        const body = bodies.get(url);
        return body ? { status: 200, body } : null;
      },
      async put() {
        return undefined;
      },
    };
    const transport: HttpTransport = {
      async request(input) {
        throw new Error(`transport called for ${input.url}`);
      },
    };
    const client = new MlbClient({
      cache,
      transport,
      clock: { now: () => 0, sleep: async () => undefined },
      userAgent: "test",
    });
    let gamePks: number[] = [];
    const result = await ingestDate("2024-06-30", client, {
      async writeBatch(batch) {
        gamePks = batch.games.map((game) => game.gamePk);
        return { pitchesUnmatched: 0 };
      },
      async syncRoster() {
        return undefined;
      },
      async recordRun() {
        return undefined;
      },
    });
    expect(gamePks).toEqual([1001]);
    expect(result.boxscoresMissing).toBe(1);
  });
});

describe("p1.2 docs and names", () => {
  it("documents the ingest return values and the exclusion constraint", () => {
    const root = repoRoot();
    const lld = readFileSync(path.join(root, "docs/lld.md"), "utf8");
    expect(lld).toContain("feedsMissing");
    expect(lld).toContain("boxscoresMissing");
    expect(lld).toContain("Promise<{ pitchesUnmatched: number }>");
    const schema = readFileSync(path.join(root, "docs/schema.md"), "utf8");
    expect(schema).toContain("roster_snapshots");
    expect(schema).toContain("daterange(from_date, COALESCE(to_date, 'infinity'::date), '[]')");
    const readme = readFileSync(path.join(root, "README.md"), "utf8");
    expect(readme).toContain("D01 through D13");
    const size = JSON.parse(readFileSync(path.join(root, "results/db-size.json"), "utf8")) as {
      tables: Record<string, number>;
    };
    expect(size.tables.roster_snapshots).toBeGreaterThan(0);
    const measure = readFileSync(path.join(root, "api/src/cli/measure.ts"), "utf8");
    expect(measure).toContain("boxscoreUrl(");
    expect(measure).toContain("liveFeedUrl(");
    const client = readFileSync(path.join(root, "api/src/mlb/client.ts"), "utf8");
    expect(client).not.toContain("MAX_ORPHAN_BODIES");
  });
});
