import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { Dataset } from "../src/domain/types.js";
import { ingestDate } from "../src/ingest/date.js";
import { estimateSize } from "../src/ingest/size.js";
import { applySnapshot } from "../src/ingest/stints.js";
import { checkDataset } from "../src/integrity/check.js";
import type { CacheStore, HttpTransport } from "../src/mlb/client.js";
import { MlbClient } from "../src/mlb/client.js";
import { liveFeedUrl } from "../src/mlb/endpoints.js";
import { repoRoot } from "../src/paths.js";

const player = {
  personId: 1,
  position: "P",
  statusCode: "A",
  statusDescription: "Active",
};

describe("same-day team change", () => {
  it("keeps the earlier stint closed on that date and opens the new team the next day", () => {
    const opened = applySnapshot([], {
      teamId: 10,
      rosterType: "active",
      date: "2024-06-01",
      players: [player],
    });
    const moved = applySnapshot(opened, {
      teamId: 20,
      rosterType: "active",
      date: "2024-06-01",
      players: [player],
    });
    expect(moved).toEqual([
      expect.objectContaining({
        personId: 1,
        teamId: 10,
        fromDate: "2024-06-01",
        toDate: "2024-06-01",
      }),
      expect.objectContaining({
        personId: 1,
        teamId: 20,
        fromDate: "2024-06-02",
        toDate: null,
      }),
    ]);
  });
});

describe("missing live feed", () => {
  it("writes the game and appearances and does not call transport for the feed", async () => {
    const calls: string[] = [];
    const bodies = new Map<string, Uint8Array>();
    const dir = path.join(repoRoot(), "fixtures", "ingest");
    for (const [url, file] of [
      [
        "https://statsapi.mlb.com/api/v1/schedule?sportId=1&date=2024-06-30",
        "schedule-2024-06-30.json",
      ],
      ["https://statsapi.mlb.com/api/v1/game/1001/boxscore", "boxscore-1001.json"],
      ["https://statsapi.mlb.com/api/v1/game/1002/boxscore", "boxscore-1002.json"],
    ] as const) {
      bodies.set(url, new Uint8Array(readFileSync(path.join(dir, file))));
    }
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
        calls.push(input.url);
        throw new Error(`transport called for ${input.url}`);
      },
    };
    const client = new MlbClient({
      cache,
      transport,
      clock: { now: () => 0, sleep: async () => undefined },
      userAgent: "test",
    });
    let games = 0;
    let appearances = 0;
    const result = await ingestDate("2024-06-30", client, {
      async writeBatch(batch) {
        games = batch.games.length;
        appearances = batch.appearances.length;
        return { pitchesUnmatched: 0 };
      },
      async syncRoster() {
        return undefined;
      },
      async recordRun() {
        return undefined;
      },
    });
    expect(games).toBe(2);
    expect(appearances).toBe(5);
    expect(result.pitches).toBe(0);
    expect(result.feedsMissing).toBe(2);
    expect(calls.filter((url) => url === liveFeedUrl(1001) || url === liveFeedUrl(1002))).toEqual(
      [],
    );
  });
});

describe("season window integrity", () => {
  it("flags a 2022 game", () => {
    const data = emptyDataset();
    data.games.push({
      gamePk: 1,
      officialDate: "2022-06-01",
      season: 2022,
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
    });
    const failures = checkDataset(data);
    expect(failures.some((row) => row.detail.includes("2022"))).toBe(true);
  });
});

describe("size estimate", () => {
  it("uses the first total plus the mean step times the remaining games", () => {
    const estimate = estimateSize({
      seasonGames: 7409,
      pitchesIncluded: true,
      bytesAfterEachGame: [352256, 393216, 425984, 458752],
    });
    const mean = (40960 + 32768 + 32768) / 3;
    expect(estimate.estimatedBytes).toBeCloseTo(352256 + mean * 7408);
    expect(estimate.estimatedBytes).not.toBe(849_723_392);
  });
});

describe("refresh date", () => {
  it("rejects a date value that is not YYYY-MM-DD", () => {
    let stderr = "";
    let status = 0;
    try {
      execFileSync("tsx", ["src/cli/refresh.ts", "--date", "2024-06-30 --live"], {
        cwd: path.join(repoRoot(), "api"),
        encoding: "utf8",
        env: {
          ...process.env,
          DATABASE_URL: "postgresql://dugout:dugout@127.0.0.1:5432/dugout",
        },
      });
    } catch (error) {
      const failed = error as { status?: number; stderr?: string; stdout?: string };
      status = failed.status ?? 1;
      stderr = `${failed.stderr ?? ""}${failed.stdout ?? ""}`;
    }
    expect(status).not.toBe(0);
    expect(stderr).toMatch(/YYYY-MM-DD/);
    expect(stderr).not.toContain('"live":true');
  });

  it("runs nightly refresh only after the deploy variable is set", () => {
    const workflow = readFileSync(
      path.join(repoRoot(), ".github", "workflows", "refresh.yml"),
      "utf8",
    );
    expect(workflow).toContain("pnpm refresh:nightly");
    expect(workflow).not.toContain("--live");
    expect(workflow).toContain("vars.DUGOUT_DEPLOYED == 'true'");
  });
});

function emptyDataset(): Dataset {
  return {
    dataVersion: "t",
    teams: [
      { id: 1, abbreviation: "HOM", league: "AL", division: "ALE" },
      { id: 2, abbreviation: "AWY", league: "AL", division: "ALE" },
    ],
    people: [],
    games: [],
    appearances: [],
    rosterStints: [],
    pitches: [],
    plateAppearances: [],
  };
}
