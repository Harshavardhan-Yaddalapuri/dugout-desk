export type AlertSignal = {
  rule: string;
  firing: boolean;
  detail: string;
};

export type AlertTransition = {
  rule: string;
  state: "firing" | "resolved";
  at: string;
  detail: string;
};

export function evaluateAlerts(
  now: string,
  signals: readonly AlertSignal[],
  openRules: readonly string[],
): AlertTransition[] {
  const open = new Set(openRules);
  const transitions: AlertTransition[] = [];
  for (const signal of signals) {
    const already = open.has(signal.rule);
    if (signal.firing && !already) {
      transitions.push({
        rule: signal.rule,
        state: "firing",
        at: now,
        detail: signal.detail,
      });
    } else if (!signal.firing && already) {
      transitions.push({
        rule: signal.rule,
        state: "resolved",
        at: now,
        detail: signal.detail,
      });
    }
  }
  return transitions;
}
