export type Freshness = {
  ageMinutes: number;
  scheduleStale: boolean;
  rosterStale: boolean;
  banner: string | null;
};

const SCHEDULE_HOURS = 2;
const ROSTER_HOURS = 3;

export function freshness(input: {
  generatedAt: string;
  now: string;
  scheduleHours?: number;
  rosterHours?: number;
}): Freshness {
  const ageMs = Date.parse(input.now) - Date.parse(input.generatedAt);
  const ageMinutes = Math.max(0, Math.round(ageMs / 60_000));
  const scheduleStale = ageMinutes > (input.scheduleHours ?? SCHEDULE_HOURS) * 60;
  const rosterStale = ageMinutes > (input.rosterHours ?? ROSTER_HOURS) * 60;
  const affected = [scheduleStale ? "schedule" : null, rosterStale ? "roster" : null].filter(
    (item): item is string => item !== null,
  );
  return {
    ageMinutes,
    scheduleStale,
    rosterStale,
    banner:
      affected.length === 0
        ? null
        : `Data is ${formatAge(ageMinutes)} old. Affected: ${affected.join(", ")}.`,
  };
}

export const STALE_HOURS = 36;

export function refreshBanner(input: {
  now: string;
  lastOkAt: string | null;
  latestFailed: boolean;
  staleHours?: number;
}): string | null {
  if (input.lastOkAt === null && !input.latestFailed) {
    return null;
  }
  const ageMs =
    input.lastOkAt === null
      ? Number.POSITIVE_INFINITY
      : Date.parse(input.now) - Date.parse(input.lastOkAt);
  const stale = ageMs > (input.staleHours ?? STALE_HOURS) * 3_600_000;
  if (!stale) {
    return null;
  }
  if (input.latestFailed) {
    return `data last refreshed ${formatEt(input.lastOkAt)}, refresh failing`;
  }
  return "data may be stale";
}

export function formatEt(iso: string | null): string {
  if (!iso) {
    return "never";
  }
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(iso));
  const read = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? "";
  return `${read("year")}-${read("month")}-${read("day")} ${read("hour")}:${read("minute")} ET`;
}

export function formatAge(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  const parts: string[] = [];
  if (hours > 0) {
    parts.push(`${hours} ${hours === 1 ? "hour" : "hours"}`);
  }
  if (hours === 0 || rest > 0) {
    parts.push(`${rest} ${rest === 1 ? "minute" : "minutes"}`);
  }
  return parts.join(" ");
}
