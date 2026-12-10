import { liveFeedUrl } from "../mlb/endpoints.js";

const lastFetch = new Map<number, number>();
const lastBody = new Map<number, unknown>();

export function resetLivePoll(): void {
  lastFetch.clear();
  lastBody.clear();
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
  const previous = lastFetch.get(gamePk);
  if (previous !== undefined && now - previous < 15_000) {
    return lastBody.get(gamePk) ?? null;
  }
  const body = await client.get(liveFeedUrl(gamePk), { fresh: true });
  lastFetch.set(gamePk, now);
  lastBody.set(gamePk, body);
  return body;
}
