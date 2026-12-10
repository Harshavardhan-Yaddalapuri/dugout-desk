const hits = new Map<string, number[]>();

function envValue(env: NodeJS.ProcessEnv, name: string): string | undefined {
  return (env as Record<string, string | undefined>)[name];
}

export function visitorKey(
  headers: Headers,
  env: NodeJS.ProcessEnv = process.env,
  socketAddress?: string | null,
): string {
  if (envValue(env, "VERCEL") === "1") {
    const forwarded = headers.get("x-vercel-forwarded-for") ?? headers.get("x-forwarded-for");
    const first = forwarded?.split(",")[0]?.trim();
    return first ? first : "anon";
  }
  const socket = socketAddress?.trim();
  return socket ? socket : "anon";
}

export function rateLimit(env: NodeJS.ProcessEnv = process.env): number {
  const raw = Number(envValue(env, "DUGOUT_RATE_LIMIT") ?? "10000");
  return Number.isFinite(raw) && raw > 0 ? raw : 10000;
}

export function visitorAllowed(
  key: string,
  nowMs: number,
  limit = rateLimit(),
  windowMs = 60_000,
): boolean {
  const start = nowMs - windowMs;
  const recent = (hits.get(key) ?? []).filter((stamp) => stamp > start);
  if (recent.length >= limit) {
    hits.set(key, recent);
    return false;
  }
  recent.push(nowMs);
  hits.set(key, recent);
  return true;
}

export function resetVisitors(): void {
  hits.clear();
}
