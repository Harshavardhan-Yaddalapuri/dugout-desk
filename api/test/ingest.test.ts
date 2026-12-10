import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ingestDate } from "../src/ingest/date.js";
import { parseBoxscore, parseLiveFeed, parseSchedule } from "../src/ingest/parse.js";
import type { CacheStore, HttpTransport } from "../src/mlb/client.js";
import { MlbClient } from "../src/mlb/client.js";
import { SeasonWindowError } from "../src/mlb/window.js";
import { repoRoot } from "../src/paths.js";

const ingestDir = path.join(repoRoot(), "fixtures", "ingest");

function body(name: string): Uint8Array {
  return new Uint8Array(readFileSync(path.join(ingestDir, name)));
}

function encode(value: unknown): Uint8Array {
  return new TextEncoder().encode(JSON.stringify(value));
}

describe("schedule parse", () => {
  it("keeps both doubleheader legs and the feed flag", () => {
    const games = parseSchedule(body("schedule-2024-06-30.json"));
    expect(games.map((game) => game.gamePk)).toEqual([1001, 1002]);
    expect(games.map((game) => game.doubleheaderFlag)).toEqual(["Y", "Y"]);
    expect(games.map((game) => game.gameNumber)).toEqual([1, 2]);
    expect(games.map((game) => game.startTimeUtc)).toEqual([
      "2024-06-30T17:05:00Z",
      "2024-06-30T23:05:00Z",
    ]);
  });

  it("keeps N and S flags and postponed or suspended status", () => {
    const games = parseSchedule(
      encode({
        dates: [
          {
            games: [
              scheduleGame({ gamePk: 1, doubleHeader: "N", status: "Postponed" }),
              scheduleGame({ gamePk: 2, doubleHeader: "S", status: "Suspended", gameNumber: 1 }),
              scheduleGame({ gamePk: 3, doubleHeader: "S", status: "Suspended", gameNumber: 2 }),
            ],
          },
        ],
      }),
    );
    expect(games.map((game) => [game.gamePk, game.doubleheaderFlag, game.status])).toEqual([
      [1, "N", "Postponed"],
      [2, "S", "Suspended"],
      [3, "S", "Suspended"],
    ]);
  });

  it("reads the park name and probable pitcher ids", () => {
    const games = parseSchedule(
      encode({
        dates: [
          {
            games: [
              scheduleGame({
                gamePk: 4,
                venue: { id: 9, name: "Home Park" },
                teams: {
                  away: {
                    team: {
                      id: 2,
                      abbreviation: "AWY",
                      league: { name: "AL" },
                      division: { name: "ALE" },
                    },
                    probablePitcher: { id: 11 },
                  },
                  home: {
                    team: {
                      id: 1,
                      abbreviation: "HOM",
                      league: { name: "AL" },
                      division: { name: "ALE" },
                    },
                    probablePitcher: { id: 10 },
                  },
                },
              }),
            ],
          },
        ],
      }),
    );
    expect(games[0]?.venueName).toBe("Home Park");
    expect(games[0]?.homeProbableId).toBe(10);
    expect(games[0]?.awayProbableId).toBe(11);
  });

  it("rejects an official date outside 2023-2025", () => {
    expect(() =>
      parseSchedule(
        encode({
          dates: [{ games: [scheduleGame({ gamePk: 9, officialDate: "2022-06-01" })] }],
        }),
      ),
    ).toThrow(SeasonWindowError);
  });
});

describe("boxscore parse", () => {
  it("maps pitches, batters faced, innings, starter, and a position player", () => {
    const parsed = parseBoxscore(body("boxscore-1001.json"));
    expect(parsed.appearances.map((row) => row.sequence)).toEqual([1, 2, 3]);
    expect(parsed.appearances).toEqual([
      expect.objectContaining({
        personId: 11,
        isStarter: true,
        pitches: 90,
        battersFaced: 24,
        innings: "6.0",
        primaryPosition: "P",
      }),
      expect.objectContaining({
        personId: 10,
        isStarter: true,
        pitches: 88,
        battersFaced: 22,
        innings: "5.0",
      }),
      expect.objectContaining({
        personId: 12,
        isStarter: false,
        pitches: 8,
        primaryPosition: "CF",
        fullName: "Fourth Outfielder",
      }),
    ]);
  });
});

describe("live feed parse", () => {
  it("numbers pitches per pitcher", () => {
    const pitches = parseLiveFeed(body("feed-1001.json"));
    expect(pitches).toEqual([
      {
        personId: 10,
        pitchNumber: 1,
        isPitch: true,
        pitchType: "FF",
        velocity: "95.4",
        spinRate: 2400,
        zone: 5,
        result: "Called Strike",
        balls: 0,
        strikes: 1,
      },
      {
        personId: 10,
        pitchNumber: 2,
        isPitch: true,
        pitchType: "FF",
        velocity: "96.2",
        spinRate: 2410,
        zone: 4,
        result: "Foul",
        balls: 0,
        strikes: 2,
      },
      {
        personId: 10,
        pitchNumber: 3,
        isPitch: true,
        pitchType: "SL",
        velocity: null,
        spinRate: null,
        zone: 7,
        result: "Ball",
        balls: 1,
        strikes: 2,
      },
    ]);
  });
});

describe("ingest date window", () => {
  it("rejects a date outside 2023-2025 before any request", async () => {
    let calls = 0;
    const transport: HttpTransport = {
      async request() {
        calls += 1;
        return { status: 200, body: encode({}) };
      },
    };
    const cache: CacheStore = {
      async get() {
        return null;
      },
      async put() {
        return undefined;
      },
    };
    const client = new MlbClient({
      transport,
      cache,
      clock: { now: () => 0, sleep: async () => undefined },
      userAgent: "test",
    });
    await expect(
      ingestDate("2022-06-01", client, {
        async writeBatch() {
          return { pitchesUnmatched: 0 };
        },
        async syncRoster() {
          return undefined;
        },
        async recordRun() {
          return undefined;
        },
      }),
    ).rejects.toBeInstanceOf(SeasonWindowError);
    expect(calls).toBe(0);
  });
});

function scheduleGame(overrides: Record<string, unknown>): Record<string, unknown> {
  return {
    gamePk: 1,
    officialDate: "2024-06-30",
    gameDate: "2024-06-30T17:05:00Z",
    doubleHeader: "N",
    gameNumber: 1,
    gameType: "R",
    teams: {
      away: {
        team: {
          id: 2,
          name: "Away",
          abbreviation: "AWY",
          league: { name: "AL" },
          division: { name: "ALE" },
        },
      },
      home: {
        team: {
          id: 1,
          name: "Home",
          abbreviation: "HOM",
          league: { name: "AL" },
          division: { name: "ALE" },
        },
      },
    },
    ...overrides,
    status: { detailedState: overrides.status ?? "Final" },
  };
}
