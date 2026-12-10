import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { replayFromFeed } from "../src/live/index.js";
import { readLiveFeed, resetLivePoll } from "../src/live/poll.js";
import { cannotReturnTomorrow, rankLive, realOutingPitches } from "../src/live/rank.js";
import {
  feedState,
  gameStateAt,
  type RecordedFeed,
  replayStep,
  WARMUP_STATUS,
} from "../src/live/state.js";
import {
  type LiveBullpenArm,
  liveDocument,
  livePanels,
  loadPolledState,
} from "../src/live/view.js";
import { estimateVsHand } from "../src/matchup/grid.js";
import { repoRoot } from "../src/paths.js";
import type { BoardPitcher } from "../src/rules/board.js";
import { defaultRules } from "../src/rules/defaults.js";
import { buildDeskCard } from "../src/seed/desk.js";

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

  it("marks Bea and Dee from the desk card and leaves a clean slate unmarked", () => {
    const card = buildDeskCard();
    const padding = new Set(
      card.games.filter((game) => game.confidencePadding).map((game) => game.gamePk),
    );
    const arms = [1, 2, 4].map((personId) => {
      const appearances = card.appearances
        .filter((row) => row.personId === personId)
        .flatMap((row) => {
          const game = card.games.find((item) => item.gamePk === row.gamePk);
          if (!game) {
            return [];
          }
          return [
            {
              id: row.id,
              gamePk: row.gamePk,
              date: game.officialDate,
              pitches: row.pitches,
              battersFaced: row.battersFaced,
              isStarter: row.isStarter,
              confidencePadding: padding.has(row.gamePk),
            },
          ];
        });
      return {
        personId,
        name: card.people.find((person) => person.id === personId)?.fullName ?? "",
        state: "Available" as const,
        estimate: 0.3,
        pa: 10,
        confidence: "low" as const,
        appearances,
      };
    });
    const panels = livePanels(arms as LiveBullpenArm[], [], "2024-06-18");
    expect(panels.ranked.find((arm) => arm.personId === 2)?.tomorrow).toBe(true);
    expect(panels.ranked.find((arm) => arm.personId === 4)?.tomorrow).toBe(true);
    expect(panels.ranked.find((arm) => arm.personId === 1)?.tomorrow).toBe(false);
  });
});

describe("real outings", () => {
  it("drops padding rows and 0 or null pitches, and keeps Dee's 49", () => {
    expect(
      realOutingPitches([
        { pitches: 49 },
        { pitches: 0, confidencePadding: true },
        { pitches: 0 },
        { pitches: null },
      ]),
    ).toEqual([49]);
    expect(realOutingPitches([{ pitches: 12, confidencePadding: true }])).toEqual([]);
    expect(realOutingPitches([])).toEqual([]);
  });

  it("drops an appearance on or after tonight from the median and the projection", () => {
    expect(
      realOutingPitches(
        [
          { pitches: 40, date: "2024-06-19" },
          { pitches: 12, date: "2024-06-17" },
          { pitches: 48, date: "2024-06-18" },
        ],
        "2024-06-18",
      ),
    ).toEqual([12]);
    const arm = {
      personId: 1,
      name: "Ace",
      state: "Available" as const,
      estimate: 0.2,
      pa: 10,
      confidence: "low" as const,
      appearances: [
        {
          id: 1,
          gamePk: 1,
          date: "2024-06-19",
          pitches: 40,
          battersFaced: 8,
          isStarter: false,
        },
      ],
    };
    expect(livePanels([arm], [], "2024-06-18").ranked[0]?.tomorrow).toBe(false);
  });
});

describe("replay ranking", () => {
  it("follows the due-up batter and marks Bea the way the desk does", () => {
    const feed = JSON.parse(
      readFileSync(path.join(repoRoot(), "fixtures/live/replay-77001.json"), "utf8"),
    ) as RecordedFeed & {
      bullpen: LiveBullpenArm[];
      burned: number[];
      date: string;
      splits: { pitcherId: number; batSide: "L" | "R"; onBase: number; out: number }[];
    };
    const step0 = replayFromFeed(feed, 0);
    const step1 = replayFromFeed(feed, 1);
    expect(step0.ranked.map((arm) => arm.personId)).toEqual([1, 2, 4]);
    expect(step1.ranked.map((arm) => arm.personId)).toEqual([2, 1, 4]);
    const card = buildDeskCard();
    const padding = new Set(
      card.games.filter((game) => game.confidencePadding).map((game) => game.gamePk),
    );
    const appearances = card.appearances
      .filter((row) => row.personId === 2)
      .flatMap((row) => {
        const game = card.games.find((item) => item.gamePk === row.gamePk);
        if (!game) {
          return [];
        }
        return [
          {
            id: row.id,
            gamePk: row.gamePk,
            date: game.officialDate,
            pitches: row.pitches,
            battersFaced: row.battersFaced,
            isStarter: row.isStarter,
            confidencePadding: padding.has(row.gamePk),
          },
        ];
      });
    const desk = livePanels(
      [
        {
          personId: 2,
          name: "Bea",
          state: "Available",
          estimate: 0.3,
          pa: 10,
          confidence: "low",
          appearances,
        },
      ],
      [],
      "2024-06-18",
    );
    expect(step0.ranked.find((arm) => arm.personId === 2)?.tomorrow).toBe(true);
    expect(step0.ranked.find((arm) => arm.personId === 2)?.tomorrow).toBe(desk.ranked[0]?.tomorrow);
    expect(step0.ranked.find((arm) => arm.personId === 1)?.tomorrow).toBe(false);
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

  it("shares one in-flight fetch and retries after a failure", async () => {
    resetLivePoll();
    let calls = 0;
    let failures = 0;
    let release: (body: unknown) => void = () => undefined;
    const held = new Promise((resolve) => {
      release = resolve;
    });
    const client = {
      async get(url: string) {
        calls += 1;
        if (url.endsWith("/77002/feed/live")) {
          failures += 1;
          if (failures === 1) {
            throw new Error("down");
          }
          return { game: 77002 };
        }
        if (url.endsWith("/77009/feed/live")) {
          return { game: 77009 };
        }
        return held;
      },
    };
    const env = { LIVE_POLL: "1" };
    const shared = Promise.all([
      readLiveFeed(client, 77001, 1_000, env),
      readLiveFeed(client, 77001, 1_000, env),
      readLiveFeed(client, 77001, 20_000, env),
    ]);
    const other = readLiveFeed(client, 77009, 1_000, env);
    await Promise.resolve();
    expect(calls).toBe(2);
    release({ game: 77001 });
    const [first, second, third] = await shared;
    expect(first).toEqual({ game: 77001 });
    expect(second).toEqual(first);
    expect(third).toEqual(first);
    expect(await other).toEqual({ game: 77009 });
    expect(calls).toBe(2);
    await expect(readLiveFeed(client, 77002, 1_000, env)).rejects.toThrow("down");
    const retried = await readLiveFeed(client, 77002, 2_000, env);
    expect(retried).toEqual({ game: 77002 });
    expect(calls).toBe(4);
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

  it("renders a linescore feed instead of the not-live board", async () => {
    resetLivePoll();
    const body = {
      liveData: {
        linescore: {
          currentInning: 7,
          inningHalf: "Top",
          outs: 1,
          teams: { away: { runs: 2 }, home: { runs: 3 } },
          offense: {
            batter: { id: 502, fullName: "Bo Right" },
            onDeck: { id: 504, fullName: "Dee Left" },
            first: { id: 501 },
          },
        },
        plays: { currentPlay: { matchup: { batSide: { code: "R" } } } },
      },
    };
    const state = feedState(body);
    expect(state?.inning).toBe(7);
    expect(state?.half).toBe("top");
    expect(state?.outs).toBe(1);
    expect(state?.awayScore).toBe(2);
    expect(state?.homeScore).toBe(3);
    expect(state?.batter.name).toBe("Bo Right");
    expect(state?.onDeck.name).toBe("Dee Left");
    expect(state?.runners.first).toBe(501);
    expect(state?.batterHand).toBe("R");
    const loaded = await loadPolledState(
      {
        async get() {
          return body;
        },
      },
      88003,
      50_000,
      { LIVE_POLL: "1" },
    );
    expect(loaded.failed).toBe(false);
    const html = liveDocument({
      heading: "Live 88003",
      banner: null,
      state: loaded.state,
      panels: null,
      board: "",
    });
    expect(html).toContain("Inning 7 top");
    expect(html).toContain("Bo Right");
    expect(html).not.toContain("not live");
  });
});

describe("platoon estimate", () => {
  it("shrinks the pitcher against the due-up batter's hand", () => {
    const plates = [
      plate(1, "R", true, "2024-06-01"),
      plate(1, "R", false, "2024-06-02"),
      plate(2, "R", false, "2024-06-01"),
      plate(1, "L", true, "2024-06-03"),
    ];
    const vsRight = estimateVsHand(plates, 1, "R", "2024-06-18");
    expect(vsRight?.pa).toBe(2);
    expect(vsRight?.confidence).toBe("low");
    expect(vsRight?.estimate).toBeGreaterThan(0);
    expect(vsRight?.estimate).toBeLessThan(1);
    expect(estimateVsHand(plates, 9, "R", "2024-06-18")).toBeNull();
  });
});

function plate(pitcherId: number, batSide: "L" | "R", onBase: boolean, officialDate: string) {
  return {
    batterId: 500 + pitcherId,
    pitcherId,
    batSide,
    pitchHand: "R" as const,
    season: 2024,
    officialDate,
    onBase,
    countsInObp: true,
  };
}
