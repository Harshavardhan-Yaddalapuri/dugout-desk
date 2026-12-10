import { liveFeedUrl } from "../mlb/endpoints.js";

const lastFetch = new Map<number, number>();
const lastBody = new Map<number, unknown>();
const inflight = new Map<number, Promise<unknown>>();

export function resetLivePoll(): void {
  lastFetch.clear();
  lastBody.clear();
  inflight.clear();
}

export function livePollEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.LIVE_POLL === "1";
}

export async function readLiveFeed(
  client: { get(url: string, options?: { fresh?: boolean }): Promise<unknown> },
  gamePk: number,
  now: number,
  env: NodeJS.ProcessEnv = process.env,
): Promise<unknown | null> {
  if (!livePollEnabled(env)) {
    return null;
  }
  const flying = inflight.get(gamePk);
  if (flying) {
    return flying;
  }
  const previous = lastFetch.get(gamePk);
  if (previous !== undefined && now - previous < 15_000) {
    return lastBody.get(gamePk) ?? null;
  }
  lastFetch.set(gamePk, now);
  let pending: Promise<unknown>;
  try {
    pending = Promise.resolve(client.get(liveFeedUrl(gamePk), { fresh: true }));
  } catch (error) {
    lastFetch.delete(gamePk);
    throw error;
  }
  const clear = () => {
    inflight.delete(gamePk);
  };
  const promise = pending.then(
    (body) => {
      lastBody.set(gamePk, body);
      clear();
      return body;
    },
    (error: unknown) => {
      lastFetch.delete(gamePk);
      clear();
      throw error;
    },
  );
  inflight.set(gamePk, promise);
  return promise;
}
