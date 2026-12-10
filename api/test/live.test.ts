import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { readLiveFeed, resetLivePoll } from "../src/live/poll.js";
import { cannotReturnTomorrow, rankLive } from "../src/live/rank.js";
import { gameStateAt, type RecordedFeed, replayStep, WARMUP_STATUS } from "../src/live/state.js";
import { loadPolledState } from "../src/live/view.js";
import { repoRoot } from "../src/paths.js";
import type { BoardPitcher } from "../src/rules/board.js";
import { defaultRules } from "../src/rules/defaults.js";

const golden = [
  { inning: 1, half: "top", outs: 1, awayScore: 0, homeScore: 0, first: 501, batter: "Bo Right" },
  { inning: 1, half: "bottom", outs: 2, awayScore: 1, homeScore: 0, first: null, batter: "Ivy" },
  { inning: 2, half: "top", outs: 0, awayScore: 1, homeScore: 0, first: null, batter: "Bo Right" },
  { inning: 2, half: "bottom", outs: 3, awayScore: 1, homeScore: 2, first: null, batter: "Kit" },
  { inning: 3, half: "top", outs: 2, awayScore: 2, homeScore: 2, first: 501, batter: "Ed Right" },
  { inning: 3, half: "bottom", outs: 1, awayScore: 2, homeScore: 3, first: null, batter: "Ivy" },
] as const;

describe("recorded game", () => {
  const feed = JSON.parse(
    readFileSync(path.join(repoRoot(), "fixtures/live/replay-77001.json"), "utf8"),
  ) as RecordedFeed;

  it("reproduces every half-inning", () => {
    expect(feed.plays).toHaveLength(golden.length);
    for (const [step, row] of golden.entries()) {
      const state = gameStateAt(feed, step);
      expect(state.inning).toBe(row.inning);
      expect(state.half).toBe(row.half);
      expect(state.outs).toBe(row.outs);
      expect(state.awayScore).toBe(row.awayScore);
      expect(state.homeScore).toBe(row.homeScore);
      expect(state.runners.first).toBe(row.first);
      expect(state.batter.name).toBe(row.batter);
    }
    expect(WARMUP_STATUS).toBe("warm-up status: not in the public feed");
  });
});

describe("live ranking", () => {
  const arms = [
    {
      personId: 2,
      name: "Bea",
      state: "Available" as const,
      estimate: 0.4,
      pa: 40,
      confidence: "medium" as const,
    },
    {
      personId: 1,
      name: "Ace",
      state: "Limited" as const,
      estimate: 0.2,
      pa: 10,
      confidence: "low" as const,
    },
    {
      personId: 4,
      name: "Dee",
      state: "Available" as const,
      estimate: null,
      pa: 0,
      confidence: "low" as const,
    },
    {
      personId: 3,
      name: "Cy",
      state: "Down" as const,
      estimate: 0.1,
      pa: 50,
      confidence: "medium" as const,
    },
  ];

  it("drops a burned arm and a Down arm, lowest estimate first", () => {
    const ranked = rankLive(arms, [2]);
    expect(ranked.map((arm) => arm.name)).toEqual(["Ace", "Dee"]);
    expect(ranked[0]?.pa).toBe(10);
    expect(ranked[0]?.confidence).toBe("low");
  });

  it("flags an arm who would be Down tomorrow and not a 20-pitch default", () => {
    const pitchers: BoardPitcher[] = [
      { personId: 1, name: "Ace", onActiveRoster: true, seasonAppearances: 0, appearances: [] },
    ];
    const state = { pitchers, rules: defaultRules };
    expect(cannotReturnTomorrow(state, 1, "2024-06-18", [35])).toBe(true);
    expect(cannotReturnTomorrow(state, 1, "2024-06-18", [])).toBe(false);
    expect(cannotReturnTomorrow(state, 1, "2024-06-18", [30, 31])).toBe(true);
    expect(cannotReturnTomorrow(state, 1, "2024-06-18", [29, 30])).toBe(true);
  });
});

describe("replay step", () => {
  it("rejects a step past the end, a negative step, and a non-integer", () => {
    expect(replayStep("6", 6).ok).toBe(false);
    expect(replayStep("-1", 6).ok).toBe(false);
    expect(replayStep("foo", 6).ok).toBe(false);
    expect(replayStep("1.5", 6).ok).toBe(false);
    expect(replayStep("0", 6)).toEqual({ ok: true, step: 0 });
  });
});

describe("LIVE_POLL", () => {
  it("does not call the client when the flag is off", async () => {
    let calls = 0;
    const body = await readLiveFeed(
      {
        async get() {
          calls += 1;
          return {};
        },
      },
      77001,
      0,
      {},
    );
    expect(body).toBeNull();
    expect(calls).toBe(0);
  });

  it("fetches at most once per 15 seconds when the flag is on", async () => {
    let calls = 0;
    const client = {
      async get(url: string) {
        calls += 1;
        return { url };
      },
    };
    const env = { LIVE_POLL: "1" };
    resetLivePoll();
    const first = await readLiveFeed(client, 88001, 1_000, env);
    const second = await readLiveFeed(client, 88001, 6_000, env);
    const third = await readLiveFeed(client, 88001, 17_000, env);
    expect(first).toEqual({ url: "https://statsapi.mlb.com/api/v1.1/game/88001/feed/live" });
    expect(second).toEqual(first);
    expect(third).toEqual({ url: "https://statsapi.mlb.com/api/v1.1/game/88001/feed/live" });
    expect(calls).toBe(2);
  });

  it("degrades when the fetch throws", async () => {
    resetLivePoll();
    const loaded = await loadPolledState(
      {
        async get() {
          throw new Error("down");
        },
      },
      88002,
      0,
      { LIVE_POLL: "1" },
    );
    expect(loaded.failed).toBe(true);
    expect(loaded.state).toBeNull();
  });
});
