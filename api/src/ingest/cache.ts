import path from "node:path";
import { USER_AGENT } from "../config.js";
import {
  type CachedBody,
  type CacheStore,
  createFetchTransport,
  DiskCache,
  type LiveLog,
  MlbClient,
  systemClock,
} from "../mlb/client.js";
import { defaultCacheDir, defaultFixturesDir } from "../paths.js";
import { FixtureStore } from "./fixture-store.js";

export class LayeredCache implements CacheStore {
  constructor(
    private readonly first: CacheStore,
    private readonly second: CacheStore,
  ) {}

  async get(url: string): Promise<CachedBody | null> {
    const hit = await this.first.get(url);
    if (hit) {
      return hit;
    }
    return this.second.get(url);
  }

  async put(url: string, value: CachedBody, fetchedAt: string): Promise<void> {
    await this.second.put(url, value, fetchedAt);
  }
}

export function openIngestClient(options: { live: boolean; onLive?: (entry: LiveLog) => void }): {
  client: MlbClient;
  cache: CacheStore;
} {
  const cache = new LayeredCache(
    new FixtureStore(path.join(defaultFixturesDir(), "ingest")),
    new DiskCache(defaultCacheDir()),
  );
  const client = new MlbClient({
    cache,
    clock: systemClock,
    userAgent: USER_AGENT,
    onLive: options.onLive,
    transport: options.live
      ? createFetchTransport()
      : {
          async request(input) {
            throw new Error(`live ingest is off for ${input.url}`);
          },
        },
  });
  return { client, cache };
}
