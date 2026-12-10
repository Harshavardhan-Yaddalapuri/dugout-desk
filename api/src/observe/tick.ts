import { commitAlerts } from "../alerts/commit.js";
import { type AlertSignal, evaluateAlerts } from "../alerts/evaluate.js";
import type { AlertSink } from "../alerts/sink.js";
import type { Clock } from "../clock.js";
import type { IngestRunStore } from "../refresh/store.js";
import { flushMetrics } from "./histogram.js";
import {
  availabilitySignal,
  errorSignal,
  freshnessSignal,
  latencySignal,
  stalledSignal,
} from "./slo.js";
import type { ErrorStore, MetricsStore } from "./stores.js";

const MINUTE = 60_000;

export async function evaluateOps(input: {
  clock: Clock;
  errors: ErrorStore;
  metrics: MetricsStore;
  runs: IngestRunStore;
  alerts: AlertSink;
}): Promise<AlertSignal[]> {
  const now = input.clock.now();
  await flushMetrics(input.metrics, input.clock);
  await input.errors.prune(new Date(now.getTime() - 14 * 24 * 60 * 60_000).toISOString());
  const metrics = await input.metrics.since(new Date(now.getTime() - 60 * MINUTE).toISOString());
  const recent = await input.errors.since(new Date(now.getTime() - MINUTE).toISOString());
  const running = await input.runs.oldestRunning();
  const lastOk = await input.runs.lastOk();
  const signals = [
    availabilitySignal(metrics, now.getTime()),
    freshnessSignal({ nowMs: now.getTime(), lastOkAt: lastOk?.finishedAt ?? null }),
    latencySignal(metrics, now.getTime()),
    stalledSignal({
      nowMs: now.getTime(),
      runningStartedAt: running?.startedAt ?? null,
    }),
    errorSignal(recent.filter((row) => row.source !== "client").length),
  ];
  const transitions = evaluateAlerts(now.toISOString(), signals, await input.alerts.openRules());
  await commitAlerts(input.alerts, transitions);
  return signals;
}
