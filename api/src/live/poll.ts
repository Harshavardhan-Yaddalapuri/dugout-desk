import { liveFeedUrl } from "../mlb/endpoints.js";

const lastFetch = new Map<number, number>();

export function livePollEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.LIVE_POLL === "1";
}

export async function readLiveFeed(
  client: { get(url: string): Promise<unknown> },
  gamePk: number,
  now: number,
  env: NodeJS.ProcessEnv = process.env,
): Promise<unknown | null> {
  if (!livePollEnabled(env)) {
    return null;
  }
  const previous = lastFetch.get(gamePk);
  if (previous !== undefined && now - previous < 15_000) {
    return null;
  }
  lastFetch.set(gamePk, now);
  return client.get(liveFeedUrl(gamePk));
}
