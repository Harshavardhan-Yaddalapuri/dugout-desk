import type { AlertTransition } from "./evaluate.js";
import { type AlertSink, postAlerts } from "./sink.js";

export async function commitAlerts(
  alerts: AlertSink,
  transitions: readonly AlertTransition[],
): Promise<void> {
  if (transitions.length > 0) {
    await alerts.apply(transitions);
  }
  const url = process.env.ALERT_WEBHOOK_URL?.trim();
  if (!url) {
    return;
  }
  const jobs = new Map<string, AlertTransition>();
  for (const pending of await alerts.pendingWebhooks()) {
    jobs.set(`${pending.rule}|${pending.state}`, {
      rule: pending.rule,
      state: pending.state,
      at: pending.at,
      detail: pending.detail,
    });
  }
  for (const transition of transitions) {
    jobs.set(`${transition.rule}|${transition.state}`, transition);
  }
  for (const job of jobs.values()) {
    try {
      await postAlerts(url, [job]);
      await alerts.recordWebhook(job.rule, job.state, true);
    } catch {
      logWebhookFailure(job.rule, job.state);
      await alerts.recordWebhook(job.rule, job.state, false);
    }
  }
}

function logWebhookFailure(rule: string, state: string): void {
  console.error(JSON.stringify({ level: "error", msg: "alert webhook", rule, state }));
}
