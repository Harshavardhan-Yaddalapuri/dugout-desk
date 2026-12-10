import { isCalendarDate } from "../mlb/window.js";

export const EVENT_NAMES = [
  "board_viewed",
  "date_selected",
  "card_exported",
  "trace_opened",
  "wrong_number_reported",
  "funnel",
] as const;

export type EventName = (typeof EVENT_NAMES)[number];

export const FUNNEL_STEPS = [
  "board_viewed",
  "date_selected",
  "trace_opened",
  "card_exported",
  "wrong_number_reported",
] as const;

export type FunnelStep = (typeof FUNNEL_STEPS)[number];

const METRICS = ["daysRest", "pitches3d", "pitches7d", "battersFaced3d", "battersFaced7d"] as const;

export const EVENT_PROPS: Record<EventName, readonly string[]> = {
  board_viewed: [],
  date_selected: ["date"],
  card_exported: ["date"],
  trace_opened: ["metric"],
  wrong_number_reported: ["metric"],
  funnel: [],
};

export type ParsedEvent = {
  name: EventName;
  props: Record<string, string>;
};

export function parseEvent(
  body: unknown,
): { ok: true; event: ParsedEvent } | { ok: false; error: string } {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return { ok: false, error: "body must be an object" };
  }
  const record = body as Record<string, unknown>;
  if (typeof record.name !== "string" || !isName(record.name)) {
    return { ok: false, error: "unknown event" };
  }
  const props = record.props ?? {};
  if (typeof props !== "object" || props === null || Array.isArray(props)) {
    return { ok: false, error: "props must be an object" };
  }
  const allowed = EVENT_PROPS[record.name];
  const entries = Object.entries(props);
  for (const [key, value] of entries) {
    if (!allowed.includes(key) || typeof value !== "string") {
      return { ok: false, error: "prop not allowed" };
    }
  }
  const clean: Record<string, string> = {};
  for (const key of allowed) {
    const value = (props as Record<string, unknown>)[key];
    if (value === undefined) {
      continue;
    }
    if (typeof value !== "string" || !validProp(key, value)) {
      return { ok: false, error: "prop not allowed" };
    }
    clean[key] = value;
  }
  return { ok: true, event: { name: record.name, props: clean } };
}

function isName(value: string): value is EventName {
  return (EVENT_NAMES as readonly string[]).includes(value);
}

function validProp(key: string, value: string): boolean {
  if (key === "date") {
    return isCalendarDate(value);
  }
  if (key === "metric") {
    return (METRICS as readonly string[]).includes(value);
  }
  return false;
}

export type FunnelDay = {
  date: string;
  counts: Record<FunnelStep, number>;
};

export function funnel(
  events: readonly { name: string; at: string }[],
  days: number,
  now: string,
): { daily: FunnelDay[]; ratios: { from: FunnelStep; to: FunnelStep; ratio: number | null }[] } {
  const dates = datesEnding(now, days);
  const daily = dates.map((date) => {
    const counts = emptyCounts();
    for (const event of events) {
      if (!isStep(event.name) || event.at.slice(0, 10) !== date) {
        continue;
      }
      counts[event.name] += 1;
    }
    return { date, counts };
  });
  const totals = emptyCounts();
  for (const day of daily) {
    for (const step of FUNNEL_STEPS) {
      totals[step] += day.counts[step];
    }
  }
  const ratios = FUNNEL_STEPS.slice(1).map((step, index) => {
    const from = FUNNEL_STEPS[index] ?? step;
    const base = totals[from];
    return { from, to: step, ratio: base === 0 ? null : totals[step] / base };
  });
  return { daily, ratios };
}

function emptyCounts(): Record<FunnelStep, number> {
  return {
    board_viewed: 0,
    date_selected: 0,
    trace_opened: 0,
    card_exported: 0,
    wrong_number_reported: 0,
  };
}

function isStep(name: string): name is FunnelStep {
  return (FUNNEL_STEPS as readonly string[]).includes(name);
}

function datesEnding(now: string, days: number): string[] {
  const dates: string[] = [];
  for (let offset = days - 1; offset >= 0; offset -= 1) {
    dates.push(shift(now, -offset));
  }
  return dates;
}

function shift(iso: string, days: number): string {
  const utc = new Date(`${iso.slice(0, 10)}T00:00:00.000Z`);
  utc.setUTCDate(utc.getUTCDate() + days);
  return utc.toISOString().slice(0, 10);
}
