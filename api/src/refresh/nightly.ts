import { evaluateAlerts } from "../alerts/evaluate.js";
import { type AlertSink, postAlerts } from "../alerts/sink.js";
import type { Clock } from "../clock.js";
import { dayBefore } from "../ingest/date.js";
import { venueLocalDate } from "../rules/availability.js";
import type { IngestRunStore } from "./store.js";

export const REFRESH_FAILED = "refresh_failed";
export const NIGHTLY_SOURCE = "schedule";
const ZONE = "America/New_York";

export interface RefreshSource {
  run(date: string): Promise<{ rows: number }>;
}

export function yesterdayEt(now: Date, zone = ZONE): string {
  return dayBefore(venueLocalDate(now.toISOString(), zone));
}

export async function runNightly(input: {
  clock: Clock;
  source: RefreshSource;
  runs: IngestRunStore;
  alerts: AlertSink;
  webhookUrl?: string | null;
  fetchImpl?: typeof fetch;
}): Promise<{ date: string; runId: number; status: "ok" | "failed" }> {
  const now = input.clock.now();
  const date = yesterdayEt(now);
  const startedAt = now.toISOString();
  const runId = await input.runs.start({
    source: NIGHTLY_SOURCE,
    startedAt,
    date,
  });
  let status: "ok" | "failed" = "ok";
  let rows = 0;
  let errorClass: string | null = null;
  try {
    const result = await input.source.run(date);
    rows = result.rows;
  } catch (error) {
    status = "failed";
    errorClass = error instanceof Error && error.name ? error.name : "Error";
  }
  const finishedAt = input.clock.now().toISOString();
  await input.runs.finish({
    id: runId,
    finishedAt,
    status,
    rows,
    errorClass,
  });
  const open = await input.alerts.openRules();
  const transitions = evaluateAlerts(
    finishedAt,
    [
      {
        rule: REFRESH_FAILED,
        firing: status === "failed",
        detail: status === "failed" ? "refresh failed" : "refresh recovered",
      },
    ],
    open,
  );
  await input.alerts.apply(transitions);
  if (input.webhookUrl && transitions.length > 0) {
    await postAlerts(input.webhookUrl, transitions, input.fetchImpl);
  }
  return { date, runId, status };
}
