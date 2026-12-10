import { ROUTE_TEMPLATES } from "./routes.js";

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;

export { ROUTE_TEMPLATES };

export function scrubMessage(message: string): string {
  return message.replace(EMAIL, "[redacted]").replace(/\d+/g, "#").slice(0, 200);
}

export function releaseId(env: NodeJS.ProcessEnv = process.env): string {
  const value = env.RELEASE?.trim();
  return value ? value : "dev";
}

export function acceptRequestId(inbound: string | null | undefined): string {
  if (inbound && inbound.length <= 64 && /^[A-Za-z0-9-]+$/.test(inbound)) {
    return inbound;
  }
  return crypto.randomUUID();
}

const STATIC_ROUTES = new Set<string>(
  ROUTE_TEMPLATES.filter((template) => !template.includes(":")),
);
const DYNAMIC_ROUTES = ROUTE_TEMPLATES.filter((template) => template.includes(":")).map(
  (template) => ({
    template,
    pattern: new RegExp(
      `^${template
        .split("/")
        .map((segment) => (segment.startsWith(":") ? "[^/]+" : segment))
        .join("/")}$`,
    ),
  }),
);

export function routeTemplate(pathname: string): string {
  const bare = (pathname.split("?")[0] ?? "").split("#")[0] ?? "";
  if (!bare.startsWith("/")) {
    return "other";
  }
  const path = bare === "/" ? "/" : bare.replace(/\/+$/, "") || "/";
  if (STATIC_ROUTES.has(path)) {
    return path;
  }
  for (const route of DYNAMIC_ROUTES) {
    if (route.pattern.test(path)) {
      return route.template;
    }
  }
  return "other";
}

export function nearestRank(samples: readonly number[], percentile: number): number {
  if (samples.length === 0) {
    throw new Error("nearest rank needs a sample");
  }
  const sorted = [...samples].sort((left, right) => left - right);
  const rank = Math.ceil((percentile / 100) * sorted.length);
  const index = Math.min(sorted.length, Math.max(1, rank)) - 1;
  const value = sorted[index];
  if (value === undefined) {
    throw new Error("nearest rank missed");
  }
  return value;
}
