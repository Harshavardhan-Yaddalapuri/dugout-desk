import { describe, expect, it } from "vitest";
import type { CacheStore, Clock, HttpTransport } from "../src/mlb/client.js";
import { MlbClient } from "../src/mlb/client.js";
import { scheduleByDateUrl, scheduleSeasonUrl } from "../src/mlb/endpoints.js";
import { recordDate, SeasonWindowError } from "../src/mlb/record.js";

class FakeClock implements Clock {
  time = 1_000_000;
  now(): number {
    return this.time;
  }
  async sleep(ms: number): Promise<void> {
    this.time += ms;
  }
}

class MemoryCache implements CacheStore {
  readonly map = new Map<string, { status: number; body: Uint8Array }>();
  async get(url: string) {
    return this.map.get(url) ?? null;
  }
  async put(
    url: string,
    value: { status: number; body: Uint8Array },
    _fetchedAt: string,
  ): Promise<void> {
    this.map.set(url, value);
  }
}

const schedule = {
  dates: [
    {
      games: [
        {
          gamePk: 746001,
          officialDate: "2024-06-30",
          doubleHeader: "Y",
          gameNumber: 1,
          status: { detailedState: "Final" },
          teams: {
            home: { team: { id: 147, abbreviation: "NYY" } },
            away: { team: { id: 111, abbreviation: "BOS" } },
          },
        },
      ],
    },
  ],
};

describe("fixture recorder", () => {
  it("refuses a date outside 2023-2025 without a request", async () => {
    let calls = 0;
    const client = new MlbClient({
      clock: new FakeClock(),
      cache: new MemoryCache(),
      userAgent: "test",
      transport: {
        async request() {
          calls += 1;
          return { status: 200, body: new Uint8Array() };
        },
      },
    });
    await expect(recordDate("2015-04-01", client)).rejects.toBeInstanceOf(SeasonWindowError);
    await expect(recordDate("2024-13-40", client)).rejects.toBeInstanceOf(SeasonWindowError);
    expect(() => scheduleByDateUrl("2024-13-40")).toThrow(SeasonWindowError);
    expect(() => scheduleSeasonUrl(2022)).toThrow(SeasonWindowError);
    expect(calls).toBe(0);
  });

  it("serves a repeated date from cache with zero further transport calls", async () => {
    const calls: string[] = [];
    const transport: HttpTransport = {
      async request(input) {
        calls.push(input.url);
        const body = input.url.includes("/schedule")
          ? Buffer.from(JSON.stringify(schedule))
          : Buffer.from("{}");
        return { status: 200, body: new Uint8Array(body) };
      },
    };
    const client = new MlbClient({
      clock: new FakeClock(),
      cache: new MemoryCache(),
      userAgent: "test",
      transport,
    });
    await recordDate("2024-06-30", client);
    const first = calls.length;
    expect(first).toBeGreaterThan(1);
    await recordDate("2024-06-30", client);
    expect(calls).toHaveLength(first);
  });
});
