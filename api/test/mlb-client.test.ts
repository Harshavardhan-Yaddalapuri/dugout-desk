import { chmod, mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  CacheCorruptError,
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
  it("keeps live starts at least 1000 ms apart when gets overlap", async () => {
    const clock = new FakeClock();
    const calls: number[] = [];
    const transport: HttpTransport = {
      async request() {
        calls.push(clock.now());
        return { status: 200, body: new TextEncoder().encode('{"ok":true}') };
      },
    };
    const client = clientFor({ clock, transport });
    const urlC = "https://statsapi.mlb.com/api/v1/schedule?date=2025-04-06";
    await client.get(URL_A);
    await Promise.all([client.get(URL_B), client.get(urlC)]);
    expect(calls).toHaveLength(3);
    const ordered = [...calls].sort((left, right) => left - right);
    const first = ordered[0];
    const second = ordered[1];
    const third = ordered[2];
    if (first === undefined || second === undefined || third === undefined) {
      throw new Error("expected three live starts");
    }
    expect(second - first).toBeGreaterThanOrEqual(1000);
    expect(third - second).toBeGreaterThanOrEqual(1000);
  });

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

  it("does not cache a truncated JSON body", async () => {
    const clock = new FakeClock();
    let calls = 0;
    const transport: HttpTransport = {
      async request() {
        calls += 1;
        return { status: 200, body: new TextEncoder().encode('{"dates":') };
      },
    };
    const client = clientFor({ clock, transport });
    await client.get(URL_A);
    await client.get(URL_A);
    expect(calls).toBe(2);
  });

  it("retries HTTP 408 on the same backoff schedule as 429", async () => {
    const clock = new FakeClock();
    const statuses = [408, 200];
    let index = 0;
    const transport: HttpTransport = {
      async request() {
        const status = statuses[index] ?? 200;
        index += 1;
        return { status, body: new TextEncoder().encode('{"ok":true}') };
      },
    };
    const client = clientFor({ clock, transport });
    const result = await client.get(URL_A);
    expect(result.status).toBe(200);
    expect(clock.sleeps).toEqual([2000]);
  });

  it("refuses a season or date outside the window before any request", async () => {
    const clock = new FakeClock();
    let calls = 0;
    const transport: HttpTransport = {
      async request() {
        calls += 1;
        return { status: 200, body: new TextEncoder().encode("{}") };
      },
    };
    const client = clientFor({ clock, transport });
    await expect(
      client.get("https://statsapi.mlb.com/api/v1/schedule?sportId=1&season=2022&gameType=R"),
    ).rejects.toThrow(/2022/);
    await expect(
      client.get("https://statsapi.mlb.com/api/v1/schedule?sportId=1&date=2024-13-40"),
    ).rejects.toThrow(/2024-13-40/);
    expect(calls).toBe(0);
  });

  it("rejects a repeated season or date that is outside the window", async () => {
    const clock = new FakeClock();
    let calls = 0;
    const transport: HttpTransport = {
      async request() {
        calls += 1;
        return { status: 200, body: new TextEncoder().encode("{}") };
      },
    };
    const client = clientFor({ clock, transport });
    await expect(
      client.get("https://statsapi.mlb.com/api/v1/schedule?sportId=1&season=2024&season=2022"),
    ).rejects.toThrow(/2022/);
    await expect(
      client.get(
        "https://statsapi.mlb.com/api/v1/schedule?sportId=1&date=2024-06-30&date=2022-06-01",
      ),
    ).rejects.toThrow(/2022-06-01/);
    expect(calls).toBe(0);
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

  it("a fresh read skips the cache and leaves the stored body in place", async () => {
    const clock = new FakeClock();
    let calls = 0;
    const transport: HttpTransport = {
      async request() {
        calls += 1;
        return {
          status: 200,
          body: new TextEncoder().encode(String(calls)),
          contentType: "text/plain",
        };
      },
    };
    const client = clientFor({ clock, transport });
    const first = await client.get(URL_A);
    const cached = await client.get(URL_A);
    const fresh = await client.get(URL_A, { fresh: true });
    const again = await client.get(URL_A);
    expect(calls).toBe(2);
    expect(cached.fromCache).toBe(true);
    expect(fresh.fromCache).toBe(false);
    expect(new TextDecoder().decode(first.body)).toBe("1");
    expect(new TextDecoder().decode(fresh.body)).toBe("2");
    expect(new TextDecoder().decode(again.body)).toBe("1");
    expect(again.fromCache).toBe(true);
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
  it("keeps the previous body when a manifest write fails mid-put", async () => {
    if (typeof process.getuid === "function" && process.getuid() === 0) {
      return;
    }
    const dir = await mkdtemp(path.join(tmpdir(), "probe-midput-"));
    const cache = new DiskCache(dir);
    const url = "https://statsapi.mlb.com/api/v1/schedule?sportId=1&date=2024-06-30";
    await cache.put(
      url,
      { status: 200, body: new TextEncoder().encode('{"generation":1}') },
      "2024-06-30T00:00:00.000Z",
    );
    await chmod(dir, 0o555);
    try {
      await cache.put(
        url,
        { status: 200, body: new TextEncoder().encode('{"generation":2}') },
        "2024-06-30T00:00:01.000Z",
      );
    } catch {
      // the denied manifest write is the failure under test
    } finally {
      await chmod(dir, 0o755);
    }
    const loaded = await cache.get(url);
    expect(new TextDecoder().decode(loaded?.body)).toBe('{"generation":1}');
  });

  it("keeps the previous body when the manifest writer throws", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "probe-manifest-throw-"));
    let writes = 0;
    const cache = new DiskCache(dir, {
      writeManifest: async (manifestPath, contents) => {
        writes += 1;
        if (writes > 1) {
          throw new Error("manifest failed");
        }
        const tmp = `${manifestPath}.hook.tmp`;
        await writeFile(tmp, contents);
        await rename(tmp, manifestPath);
      },
    });
    const url = "https://statsapi.mlb.com/api/v1/schedule?sportId=1&date=2024-06-30";
    const first = new TextEncoder().encode('{"generation":1}');
    await cache.put(url, { status: 200, body: first }, "2024-06-30T00:00:00.000Z");
    await expect(
      cache.put(
        url,
        { status: 200, body: new TextEncoder().encode('{"generation":2}') },
        "2024-06-30T00:00:01.000Z",
      ),
    ).rejects.toThrow(/manifest failed/);
    const loaded = await cache.get(url);
    expect(new TextDecoder().decode(loaded?.body)).toBe('{"generation":1}');
  });

  it("refetches and repairs one corrupt cache entry", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "mlb-cache-repair-"));
    const cache = new DiskCache(dir);
    const body = new TextEncoder().encode('{"generation":1}');
    await cache.put(URL_A, { status: 200, body }, "2024-06-30T00:00:00.000Z");
    const manifest = JSON.parse(await readFile(path.join(dir, "manifest.json"), "utf8")) as {
      entries: { file: string }[];
    };
    const file = manifest.entries[0]?.file;
    if (!file) {
      throw new Error("missing cache body path");
    }
    await writeFile(path.join(dir, file), new TextEncoder().encode('{"generation":9}'));
    let calls = 0;
    const client = new MlbClient({
      cache,
      clock: new FakeClock(),
      userAgent: "test",
      transport: {
        async request() {
          calls += 1;
          return {
            status: 200,
            body: new TextEncoder().encode('{"generation":2}'),
            contentType: "application/json",
          };
        },
      },
    });
    const repaired = await client.get(URL_A);
    expect(calls).toBe(1);
    expect(repaired.fromCache).toBe(false);
    expect(new TextDecoder().decode(repaired.body)).toBe('{"generation":2}');
    const again = await client.get(URL_A);
    expect(calls).toBe(1);
    expect(again.fromCache).toBe(true);
    expect(new TextDecoder().decode(again.body)).toBe('{"generation":2}');
  });

  it("does not cache an empty body or a truncated JSON string", async () => {
    const clock = new FakeClock();
    const bodies = ["", '"abc'];
    for (const text of bodies) {
      let calls = 0;
      const client = clientFor({
        clock,
        transport: {
          async request() {
            calls += 1;
            return {
              status: 200,
              body: new TextEncoder().encode(text),
              contentType: "application/json",
            };
          },
        },
      });
      const url = `${URL_A}&n=${encodeURIComponent(text)}`;
      await client.get(url);
      await client.get(url);
      expect(calls).toBe(2);
    }
  });

  it("caches the text/plain usage notice", async () => {
    const clock = new FakeClock();
    let calls = 0;
    const notice = await readFile(
      path.join(path.resolve(import.meta.dirname, "../../fixtures/evidence/copyright.txt")),
    );
    const client = clientFor({
      clock,
      transport: {
        async request() {
          calls += 1;
          return { status: 200, body: new Uint8Array(notice), contentType: "text/plain" };
        },
      },
    });
    await client.get("https://gdx.mlb.com/components/copyright.txt");
    await client.get("https://gdx.mlb.com/components/copyright.txt");
    expect(calls).toBe(1);
  });

  it("keeps both urls after concurrent puts", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "mlb-cache-race-"));
    const cache = new DiskCache(dir);
    const first = new TextEncoder().encode('{"a":1}');
    const second = new TextEncoder().encode('{"b":2}');
    await Promise.all([
      cache.put(URL_A, { status: 200, body: first }, "2026-12-09T12:00:00.000Z"),
      cache.put(URL_B, { status: 200, body: second }, "2026-12-09T12:00:01.000Z"),
    ]);
    const loadedA = await cache.get(URL_A);
    const loadedB = await cache.get(URL_B);
    expect(new TextDecoder().decode(loadedA?.body)).toBe('{"a":1}');
    expect(new TextDecoder().decode(loadedB?.body)).toBe('{"b":2}');
  });

  it("refuses a manifest whose entries field is not an array", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "mlb-cache-bad-manifest-"));
    const cache = new DiskCache(dir);
    const manifestPath = path.join(dir, "manifest.json");
    const original = `${JSON.stringify({ entries: { nope: true } })}\n`;
    await writeFile(manifestPath, original);
    await expect(cache.get(URL_A)).rejects.toBeInstanceOf(CacheCorruptError);
    await expect(
      cache.put(
        URL_A,
        { status: 200, body: new TextEncoder().encode("{}") },
        "2026-12-09T12:00:00.000Z",
      ),
    ).rejects.toBeInstanceOf(CacheCorruptError);
    expect(await readFile(manifestPath, "utf8")).toBe(original);
  });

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

  it("keeps a shared body when a new url fails before its manifest entry is published", async () => {
    if (typeof process.getuid === "function" && process.getuid() === 0) {
      return;
    }
    const dir = await mkdtemp(path.join(tmpdir(), "mlb-cache-shared-"));
    const cache = new DiskCache(dir);
    const body = new TextEncoder().encode('{"same":true}');
    await cache.put(URL_A, { status: 200, body }, "2024-06-30T00:00:00.000Z");
    await chmod(dir, 0o555);
    try {
      await cache.put(URL_B, { status: 200, body }, "2024-06-30T00:00:01.000Z");
    } catch {
      // the denied manifest write is the failure under test
    } finally {
      await chmod(dir, 0o755);
    }
    const loaded = await cache.get(URL_A);
    expect(new TextDecoder().decode(loaded?.body)).toBe('{"same":true}');
  });

  it("keeps a body that a throwing manifest writer already published", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "mlb-cache-published-"));
    let writes = 0;
    const cache = new DiskCache(dir, {
      writeManifest: async (manifestPath, contents) => {
        writes += 1;
        await writeFile(manifestPath, contents);
        if (writes > 1) {
          throw new Error("published then threw");
        }
      },
    });
    const body = new TextEncoder().encode('{"same":true}');
    await cache.put(URL_A, { status: 200, body }, "2024-06-30T00:00:00.000Z");
    await expect(
      cache.put(URL_B, { status: 200, body }, "2024-06-30T00:00:01.000Z"),
    ).rejects.toThrow(/published then threw/);
    const loadedA = await cache.get(URL_A);
    const loadedB = await cache.get(URL_B);
    expect(new TextDecoder().decode(loadedA?.body)).toBe('{"same":true}');
    expect(new TextDecoder().decode(loadedB?.body)).toBe('{"same":true}');
  });

  it("refetches when the manifest entry's body file is missing", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "mlb-cache-missing-"));
    const cache = new DiskCache(dir);
    await cache.put(
      URL_A,
      { status: 200, body: new TextEncoder().encode('{"generation":1}') },
      "2024-06-30T00:00:00.000Z",
    );
    const manifest = JSON.parse(await readFile(path.join(dir, "manifest.json"), "utf8")) as {
      entries: { file: string }[];
    };
    const file = manifest.entries[0]?.file;
    if (!file) {
      throw new Error("missing cache body path");
    }
    await rm(path.join(dir, file));
    let calls = 0;
    const client = new MlbClient({
      cache,
      clock: new FakeClock(),
      userAgent: "test",
      transport: {
        async request() {
          calls += 1;
          return {
            status: 200,
            body: new TextEncoder().encode('{"generation":2}'),
            contentType: "application/json",
          };
        },
      },
    });
    const repaired = await client.get(URL_A);
    expect(calls).toBe(1);
    expect(repaired.fromCache).toBe(false);
    expect(new TextDecoder().decode(repaired.body)).toBe('{"generation":2}');
  });

  it("reports a null manifest entry as a corrupt manifest", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "mlb-cache-null-entry-"));
    const cache = new DiskCache(dir);
    const manifestPath = path.join(dir, "manifest.json");
    const original = `${JSON.stringify({ entries: [null] })}\n`;
    await writeFile(manifestPath, original);
    await expect(cache.get(URL_A)).rejects.toMatchObject({
      name: "CacheCorruptError",
      scope: "manifest",
    });
    expect(await readFile(manifestPath, "utf8")).toBe(original);
  });

  it("removes body files that the manifest does not reference", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "mlb-cache-orphan-"));
    const cache = new DiskCache(dir);
    await cache.put(URL_A, { status: 200, body: Uint8Array.of(1) }, "2024-06-30T00:00:00.000Z");
    const orphan = path.join(dir, "bodies", "not-in-the-manifest");
    await writeFile(orphan, Uint8Array.of(9));
    await cache.put(URL_B, { status: 200, body: Uint8Array.of(2, 3) }, "2024-06-30T00:00:01.000Z");
    await expect(readFile(orphan)).rejects.toThrow();
    expect(Array.from((await cache.get(URL_A))?.body ?? [])).toEqual([1]);
    expect(Array.from((await cache.get(URL_B))?.body ?? [])).toEqual([2, 3]);
  });
});
