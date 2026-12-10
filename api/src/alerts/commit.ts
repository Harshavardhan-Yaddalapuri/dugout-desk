import type { AlertTransition } from "./evaluate.js";
import { type AlertSink, postAlerts } from "./sink.js";

export async function commitAlerts(
  alerts: AlertSink,
  transitions: readonly AlertTransition[],
): Promise<void> {
  if (transitions.length === 0) {
    return;
  }
  await alerts.apply(transitions);
  const url = process.env.ALERT_WEBHOOK_URL?.trim();
  if (!url) {
    return;
  }
  await postAlerts(url, transitions);
}
