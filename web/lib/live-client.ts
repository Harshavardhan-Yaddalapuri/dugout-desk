import { USER_AGENT } from "@dugout-desk/api/config";
import { resetLivePoll } from "@dugout-desk/api/live";
import { createFetchTransport, DiskCache, MlbClient } from "@dugout-desk/api/mlb";
import { defaultCacheDir } from "@dugout-desk/api/paths";

let sharedClient: MlbClient | null = null;
let nowMs = (): number => Date.now();

export function useLiveClient(client: MlbClient | null, now?: () => number): void {
  sharedClient = client;
  nowMs = now ?? (() => Date.now());
  resetLivePoll();
}

export function liveNow(): number {
  return nowMs();
}

export function liveClient(): MlbClient {
  sharedClient ??= new MlbClient({
    transport: createFetchTransport(),
    cache: new DiskCache(defaultCacheDir()),
    clock: {
      now: () => Date.now(),
      sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    },
    userAgent: USER_AGENT,
  });
  return sharedClient;
}
