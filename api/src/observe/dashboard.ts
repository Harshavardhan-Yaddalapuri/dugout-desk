import type { AlertSignal } from "../alerts/evaluate.js";
import type { AlertRow } from "../alerts/sink.js";
import type { IngestRunRow } from "../refresh/store.js";
import { sloStateLabel } from "./slo.js";
import type { ErrorRow, MetricRow } from "./stores.js";

export type IngestSummary = {
  source: string;
  runs: number;
  rows: number;
  failures: number;
  durationMs: number;
};

export function summarizeIngest(runs: readonly IngestRunRow[]): IngestSummary[] {
  const groups = new Map<string, IngestSummary>();
  for (const run of runs) {
    const source = run.source || "unknown";
    const current = groups.get(source) ?? {
      source,
      runs: 0,
      rows: 0,
      failures: 0,
      durationMs: 0,
    };
    current.runs += 1;
    current.rows += run.rows ?? 0;
    if (run.status === "failed") {
      current.failures += 1;
    }
    if (run.finishedAt && run.startedAt) {
      current.durationMs += Date.parse(run.finishedAt) - Date.parse(run.startedAt);
    }
    groups.set(source, current);
  }
  return [...groups.values()];
}

function cell(value: string): string {
  return `<td>${escapeHtml(value)}</td>`;
}

function escapeHtml(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

export function renderOps(input: {
  errors: readonly ErrorRow[];
  metrics: readonly MetricRow[];
  ingest: readonly IngestSummary[];
  signals: readonly AlertSignal[];
  alerts: readonly AlertRow[];
  abandoned?: readonly { rule: string; detail?: string }[];
}): string {
  const errors = input.errors
    .map(
      (row) =>
        `<tr>${cell(row.route)}${cell(row.release)}${cell(row.errorClass)}${cell(row.message)}${cell(row.requestId)}</tr>`,
    )
    .join("");
  const metrics = input.metrics
    .map(
      (row) =>
        `<tr>${cell(row.route)}${cell(String(row.p50))}${cell(String(row.p95))}${cell(String(row.p99))}${cell(String(row.count))}</tr>`,
    )
    .join("");
  const ingest = input.ingest
    .map(
      (row) =>
        `<tr>${cell(row.source)}${cell(String(row.rows))}${cell(String(row.durationMs))}${cell(String(row.failures))}</tr>`,
    )
    .join("");
  const slos = input.signals
    .map((row) => `<tr>${cell(row.rule)}${cell(sloStateLabel(row))}${cell(row.detail)}</tr>`)
    .join("");
  const alerts = input.alerts
    .filter((row) => row.state === "firing")
    .map((row) => `<tr>${cell(row.rule)}${cell(row.state)}${cell(row.detail)}</tr>`)
    .join("");
  const abandoned = (input.abandoned ?? [])
    .map((row) => `<tr>${cell(row.rule)}${cell("abandoned")}${cell(row.detail ?? "")}</tr>`)
    .join("");
  return `<main><h1>Ops</h1>
<h2>Errors</h2><table><thead><tr><th>Route</th><th>Release</th><th>Class</th><th>Message</th><th>Request</th></tr></thead><tbody>${errors}</tbody></table>
<h2>Latency</h2><table><thead><tr><th>Route</th><th>p50</th><th>p95</th><th>p99</th><th>Count</th></tr></thead><tbody>${metrics}</tbody></table>
<h2>Ingest</h2><table><thead><tr><th>Source</th><th>Rows</th><th>Duration ms</th><th>Failures</th></tr></thead><tbody>${ingest}</tbody></table>
<h2>SLOs</h2><table><thead><tr><th>Rule</th><th>State</th><th>Detail</th></tr></thead><tbody>${slos}${alerts}${abandoned}</tbody></table>
</main>`;
}
