import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { outingVelocity, primaryPitchType, stuffLine, stuffTrend } from "../src/domain/stuff.js";
import { parseLiveFeed } from "../src/ingest/parse.js";
import { repoRoot } from "../src/paths.js";

const knownSpeeds = [95.4, 96.2] as const;

describe("stuff trend", () => {
  it("says down when the last two outings sit below the baseline", () => {
    const trend = stuffTrend([95, 94, 93, 92, 90], 95);
    expect(trend.delta).toBeCloseTo(-4, 6);
    expect(trend.read).toBe("down 4.0 mph over last two outings");
  });

  it("says up when the last two outings sit above the baseline", () => {
    const trend = stuffTrend([90, 91, 92, 94, 96], 90);
    expect(trend.delta).toBeCloseTo(5, 6);
    expect(trend.read).toBe("up 5.0 mph over last two outings");
  });

  it("says steady when the delta is under half a mile an hour", () => {
    const trend = stuffTrend([94.2, 94.4], 94.2);
    expect(trend.delta).toBeCloseTo(0.1, 6);
    expect(trend.read).toBe("steady");
  });

  it("says not enough outings when fewer than two outings or the baseline is missing", () => {
    expect(stuffTrend([95], 95).read).toBe("not enough outings");
    expect(stuffTrend([95], 95).delta).toBeNull();
    expect(stuffTrend([95, 96], null).read).toBe("not enough outings");
    expect(stuffTrend([], null).read).toBe("not enough outings");
  });
});

describe("known outing", () => {
  it("matches the hand-copied speeds in feed-1001 and their fastball mean", () => {
    const body = readFileSync(path.join(repoRoot(), "fixtures/ingest/feed-1001.json"));
    const pitches = parseLiveFeed(new Uint8Array(body)).filter((row) => row.personId === 10);
    expect(pitches.map((row) => row.velocity)).toEqual(["95.4", "96.2", null]);
    expect(pitches.map((row) => row.pitchType)).toEqual(["FF", "FF", "SL"]);
    expect(pitches.map((row) => row.spinRate)).toEqual([2400, 2410, null]);
    expect(pitches.map((row) => row.zone)).toEqual([5, 4, 7]);
    expect(pitches[2]?.velocity).toBeNull();
    const samples = pitches.map((row) => ({
      pitchType: row.pitchType,
      velocity: row.velocity === null ? null : Number(row.velocity),
      isPitch: row.isPitch,
    }));
    expect(primaryPitchType(samples)).toBe("FF");
    expect(outingVelocity(samples, "FF")).toBeCloseTo((knownSpeeds[0] + knownSpeeds[1]) / 2, 6);
    expect(outingVelocity(samples, "FF")).toBeCloseTo(95.8, 6);
  });

  it("leaves a missing speed out of the mean", () => {
    expect(
      outingVelocity(
        [
          { pitchType: "FF", velocity: 95.4, isPitch: true },
          { pitchType: "FF", velocity: null, isPitch: true },
        ],
        "FF",
      ),
    ).toBe(95.4);
  });

  it("uses the most-thrown type when the outing has no fastball", () => {
    const samples = [
      { pitchType: "SL", velocity: 85, isPitch: true },
      { pitchType: "SL", velocity: 84, isPitch: true },
      { pitchType: "CH", velocity: 83, isPitch: true },
    ];
    expect(primaryPitchType(samples)).toBe("SL");
  });
});

describe("board stuff line", () => {
  it("prints the last five outing velocities and the read", () => {
    const line = stuffLine(
      [
        { date: "2024-06-01", season: 2024, pitches: ff(95) },
        { date: "2024-06-05", season: 2024, pitches: ff(94) },
        { date: "2024-06-08", season: 2024, pitches: ff(93) },
        { date: "2024-06-12", season: 2024, pitches: ff(92) },
        { date: "2024-06-15", season: 2024, pitches: ff(90) },
      ],
      { date: "2024-06-18", season: 2024 },
    );
    expect(line).toBe("95.0 94.0 93.0 92.0 90.0 down 1.8 mph over last two outings");
  });

  it("says not enough outings when the desk has no pitch detail", () => {
    expect(stuffLine([], { date: "2024-06-18", season: 2024 })).toBe("not enough outings");
  });
});

function ff(speed: number) {
  return [{ pitchType: "FF", velocity: speed, isPitch: true }];
}
