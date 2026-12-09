import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  type CacheStore,
  type Clock,
  DiskCache,
  type HttpTransport,
  MlbClient,
  MlbGiveUpError,
  TimeoutError,
} from "../src/mlb/client.js";

const URL_A = "https://statsapi.mlb.com/api/v1/schedule?date=2024-06-30";
const URL_B = "https://statsapi.mlb.com/api/v1/schedule?date=2023-06-15";

class FakeClock implements Clock {
  time = 0;
  sleeps: number[] = [];

  now(): number {
    return this.time;
  }

  async sleep(ms: number): Promise<void> {
    this.sleeps.push(ms);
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

function clientFor(options: {
  clock: FakeClock;
  transport: HttpTransport;
  cache?: CacheStore;
}): MlbClient {
  return new MlbClient({
    transport: options.transport,
    cache: options.cache ?? new MemoryCache(),
    clock: options.clock,
    userAgent: "dugout-desk-test",
  });
}

describe("mlb client", () => {
  it("spaces consecutive live requests at least 1000 ms apart", async () => {
    const clock = new FakeClock();
    const calls: number[] = [];
    const transport: HttpTransport = {
      async request() {
        calls.push(clock.now());
        return { status: 200, body: Uint8Array.of(1) };
      },
    };
    const client = clientFor({ clock, transport });
    await client.get(URL_A);
    await client.get(URL_B);
    expect(calls).toEqual([0, 1000]);
    expect(clock.sleeps).toEqual([1000]);
  });

  it("backs off on 429 and gives up after 4 retries", async () => {
    const clock = new FakeClock();
    let calls = 0;
    const transport: HttpTransport = {
      async request() {
        calls += 1;
        return { status: 429, body: new Uint8Array() };
      },
    };
    const logged: number[] = [];
    const client = new MlbClient({
      transport,
      cache: new MemoryCache(),
      clock,
      userAgent: "dugout-desk-test",
      onLive(entry) {
        if (typeof entry.status === "number") {
          logged.push(entry.status);
        }
      },
    });
    await expect(client.get(URL_A)).rejects.toBeInstanceOf(MlbGiveUpError);
    expect(calls).toBe(5);
    expect(logged).toEqual([429, 429, 429, 429, 429]);
    expect(clock.sleeps).toEqual([2000, 4000, 8000, 16000]);
  });

  it("uses the same backoff schedule for 5xx and timeouts", async () => {
    const clock = new FakeClock();
    const statuses: Array<number | "timeout"> = [503, "timeout", 500, 502, 200];
    let index = 0;
    const transport: HttpTransport = {
      async request() {
        const next = statuses[index] ?? 200;
        index += 1;
        if (next === "timeout") {
          throw new TimeoutError();
        }
        return { status: next, body: Uint8Array.of(7) };
      },
    };
    const client = clientFor({ clock, transport });
    const result = await client.get(URL_A);
    expect(result.status).toBe(200);
    expect(result.fromCache).toBe(false);
    expect(clock.sleeps).toEqual([2000, 4000, 8000, 16000]);
  });

  it("serves a repeated url from cache with zero further transport calls", async () => {
    const clock = new FakeClock();
    let calls = 0;
    const body = Uint8Array.of(9, 8, 7);
    const transport: HttpTransport = {
      async request() {
        calls += 1;
        return { status: 200, body };
      },
    };
    const client = clientFor({ clock, transport });
    const first = await client.get(URL_A);
    const second = await client.get(URL_A);
    expect(calls).toBe(1);
    expect(first.fromCache).toBe(false);
    expect(second.fromCache).toBe(true);
    expect(Array.from(second.body)).toEqual([9, 8, 7]);
    expect(clock.sleeps).toEqual([]);
  });

  it("does not call the transport when the disk cache already has the url", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "mlb-cache-"));
    const cache = new DiskCache(dir);
    const body = Uint8Array.from([1, 2, 3, 4]);
    await cache.put(URL_A, { status: 200, body }, "2026-12-09T12:00:00.000Z");
    let calls = 0;
    const client = clientFor({
      clock: new FakeClock(),
      cache,
      transport: {
        async request() {
          calls += 1;
          return { status: 200, body: new Uint8Array() };
        },
      },
    });
    const result = await client.get(URL_A);
    expect(calls).toBe(0);
    expect(result.fromCache).toBe(true);
    expect(Array.from(result.body)).toEqual([1, 2, 3, 4]);
  });

  it("sends a descriptive user agent on live requests", async () => {
    const seen: Record<string, string>[] = [];
    const client = clientFor({
      clock: new FakeClock(),
      transport: {
        async request(input) {
          seen.push(input.headers);
          return { status: 200, body: Uint8Array.of(1) };
        },
      },
    });
    await client.get(URL_A);
    expect(seen[0]?.["user-agent"]).toBe("dugout-desk-test");
  });
});

describe("disk cache", () => {
  it("rejects a body whose sha256 does not match the manifest", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "mlb-cache-bad-"));
    const cache = new DiskCache(dir);
    await cache.put(URL_A, { status: 200, body: Uint8Array.of(1) }, "2026-12-09T12:00:00.000Z");
    const manifest = JSON.parse(await readFile(path.join(dir, "manifest.json"), "utf8")) as {
      entries: { url: string; file: string }[];
    };
    const file = manifest.entries[0]?.file;
    expect(file).toEqual(expect.any(String));
    if (!file) {
      throw new Error("cache manifest is missing the body file");
    }
    await writeFile(path.join(dir, file), Uint8Array.of(2));
    await expect(cache.get(URL_A)).rejects.toThrow(/sha256/i);
  });
});
