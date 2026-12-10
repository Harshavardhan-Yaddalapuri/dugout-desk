import { type CacheStore, type Clock, type HttpTransport, MlbClient } from "@dugout-desk/api/mlb";
import { afterEach, describe, expect, it } from "vitest";
import { GET } from "../app/live/route";
import { useLiveClient } from "../lib/live-client";

class MapCache implements CacheStore {
  readonly rows = new Map<string, { status: number; body: Uint8Array }>();

  async get(url: string) {
    return this.rows.get(url) ?? null;
  }

  async put(url: string, value: { status: number; body: Uint8Array }): Promise<void> {
    this.rows.set(url, value);
  }
}

function linescore(name: string): string {
  return JSON.stringify({
    liveData: {
      linescore: {
        currentInning: 4,
        inningHalf: "Bottom",
        outs: 2,
        teams: { away: { runs: 1 }, home: { runs: 2 } },
        offense: {
          batter: { id: 9, fullName: name },
          onDeck: { id: 10, fullName: "Next" },
        },
      },
    },
    bullpen: [],
  });
}

describe("LIVE_POLL route", () => {
  const previous = process.env.LIVE_POLL;

  afterEach(() => {
    useLiveClient(null);
    if (previous === undefined) {
      delete process.env.LIVE_POLL;
    } else {
      process.env.LIVE_POLL = previous;
    }
  });

  it("refreshes a cached live url after 15 seconds and renders the new feed", async () => {
    let now = 0;
    let calls = 0;
    const cache = new MapCache();
    const clock: Clock = {
      now: () => now,
      sleep: async () => undefined,
    };
    const transport: HttpTransport = {
      async request() {
        calls += 1;
        const name = calls === 1 ? "Gen One" : "Gen Two";
        return {
          status: 200,
          body: new TextEncoder().encode(linescore(name)),
          contentType: "application/json",
        };
      },
    };
    useLiveClient(
      new MlbClient({
        transport,
        cache,
        clock,
        userAgent: "dugout-desk-test",
      }),
      () => now,
    );
    process.env.LIVE_POLL = "1";
    const url = "http://127.0.0.1/live?gamePk=88001";

    now = 0;
    const first = await GET(new Request(url));
    expect(first.status).toBe(200);
    expect(await first.text()).toContain("Gen One");
    expect(calls).toBe(1);

    now = 5_000;
    const second = await GET(new Request(url));
    expect(await second.text()).toContain("Gen One");
    expect(calls).toBe(1);

    now = 16_000;
    const third = await GET(new Request(url));
    const html = await third.text();
    expect(html).toContain("Gen Two");
    expect(html).not.toContain("Gen One");
    expect(calls).toBe(2);
    expect(cache.rows.size).toBe(0);
  });

  it("serves two overlapping live requests from one transport call", async () => {
    let calls = 0;
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const transport: HttpTransport = {
      async request(input) {
        calls += 1;
        await gate;
        const game = input.url.includes("/77009/") ? "Other" : "Held";
        return {
          status: 200,
          body: new TextEncoder().encode(linescore(game)),
          contentType: "application/json",
        };
      },
    };
    useLiveClient(
      new MlbClient({
        transport,
        cache: new MapCache(),
        clock: { now: () => 1_000, sleep: async () => undefined },
        userAgent: "dugout-desk-test",
      }),
      () => 1_000,
    );
    process.env.LIVE_POLL = "1";
    const pending = Promise.all([
      GET(new Request("http://127.0.0.1/live?gamePk=77001&x=1")),
      GET(new Request("http://127.0.0.1/live?gamePk=77001&x=2")),
    ]);
    const other = GET(new Request("http://127.0.0.1/live?gamePk=77009&x=1"));
    await new Promise((resolve) => setTimeout(resolve, 30));
    release();
    const [first, second] = await pending;
    expect(await first.text()).toContain("Held");
    expect(await second.text()).toContain("Held");
    expect(await (await other).text()).toContain("Other");
    expect(calls).toBe(2);
  });
});
