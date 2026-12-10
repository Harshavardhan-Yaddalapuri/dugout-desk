import { ROUTE_TEMPLATES } from "./routes.js";

const ZERO_WIDTH = /\u180E|\u200B|\u200C|\u200D|\u2060|\uFEFF/g;
const LOCAL_HOST = /[^\s@<>]+@[^\s@<>]+/g;
const ERROR_CLASS = /^[A-Za-z0-9_]{1,64}$/;

export { ROUTE_TEMPLATES };

export function redactAddresses(value: string): string {
  return value.normalize("NFKC").replace(ZERO_WIDTH, "").replace(LOCAL_HOST, "[redacted]");
}

export function scrubMessage(message: string): string {
  return redactAddresses(message).replace(/\d+/g, "#").slice(0, 200);
}

export function sanitizeErrorClass(value: string): string {
  return ERROR_CLASS.test(value) ? value : "Error";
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
