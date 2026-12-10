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
  for (;;) {
    const jobs = await alerts.claimWebhooks(crypto.randomUUID());
    if (jobs.length === 0) {
      return;
    }
    let retryableFailure = false;
    for (const job of jobs) {
      try {
        await postAlerts(url, [
          { rule: job.rule, state: job.state, at: job.at, detail: job.detail },
        ]);
        await alerts.recordWebhook(job.id, true);
      } catch {
        logWebhookFailure(job.rule, job.state);
        await alerts.recordWebhook(job.id, false);
        if (job.attempts + 1 < 3) {
          retryableFailure = true;
        }
      }
    }
    if (retryableFailure) {
      return;
    }
  }
}

function logWebhookFailure(rule: string, state: string): void {
  console.error(JSON.stringify({ level: "error", msg: "alert webhook", rule, state }));
}
