function envValue(env: NodeJS.ProcessEnv, name: string): string | undefined {
  return (env as Record<string, string | undefined>)[name];
}

export function platformClientKey(
  headers: Headers,
  env: NodeJS.ProcessEnv = process.env,
  socketAddress?: string | null,
): string {
  if (envValue(env, "VERCEL") === "1") {
    const forwarded = headers.get("x-vercel-forwarded-for") ?? headers.get("x-forwarded-for");
    const first = forwarded?.split(",")[0]?.trim();
    return first ? first : "anon";
  }
  const socket = (socketAddress ?? headers.get("x-dugout-socket"))?.trim();
  return socket ? socket : "anon";
}
