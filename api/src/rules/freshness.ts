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
