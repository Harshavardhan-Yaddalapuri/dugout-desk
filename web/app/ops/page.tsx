import { funnel, openEventStore } from "@dugout-desk/api/events";
import {
  availabilitySignal,
  errorSignal,
  freshnessSignal,
  latencySignal,
  openErrorStore,
  openMetricsStore,
  sloStateLabel,
  stalledSignal,
  summarizeIngest,
} from "@dugout-desk/api/observe";
import { opsRecords } from "@dugout-desk/api/ops";
import { tokenMatches } from "@dugout-desk/api/reports";
import { cookies, headers } from "next/headers";
import { notFound } from "next/navigation";

export const dynamic = "force-dynamic";

export default async function OpsPage() {
  const expected = process.env.ADMIN_TOKEN;
  const header = (await headers()).get("x-admin-token");
  const cookie = (await cookies()).get("admin_token")?.value ?? null;
  if (!tokenMatches(expected, header) && !tokenMatches(expected, cookie)) {
    notFound();
  }
  const now = new Date();
  const dayAgo = new Date(now.getTime() - 24 * 3_600_000).toISOString();
  const hourAgo = new Date(now.getTime() - 3_600_000).toISOString();
  const errors = await openErrorStore().since(dayAgo);
  const metrics = await openMetricsStore().since(hourAgo);
  const databaseUrl = process.env.DATABASE_URL;
  const records =
    process.env.DATA_MODE === "postgres" && databaseUrl
      ? await opsRecords(databaseUrl, new Date(now.getTime() - 7 * 86_400_000).toISOString())
      : {
          ingest: [],
          alerts: [],
          abandoned: [],
          latest: null,
          lastOk: null,
          oldestRunning: null,
        };
  const signals = [
    availabilitySignal(metrics, now.getTime()),
    freshnessSignal({ nowMs: now.getTime(), lastOkAt: records.lastOk?.finishedAt ?? null }),
    latencySignal(metrics, now.getTime()),
    stalledSignal({
      nowMs: now.getTime(),
      runningStartedAt: records.oldestRunning?.startedAt ?? null,
    }),
    errorSignal(
      errors.filter(
        (row) => row.source !== "client" && Date.parse(row.at) >= now.getTime() - 60_000,
      ).length,
    ),
  ];
  const view = funnel(await openEventStore().list(), 7, now.toISOString().slice(0, 10));
  const ingest = summarizeIngest(records.ingest);
  const openAlerts = records.alerts.filter((row) => row.state === "firing");
  return (
    <main>
      <h1>Ops</h1>
      <h2>Errors</h2>
      <table>
        <thead>
          <tr>
            <th>Route</th>
            <th>Release</th>
            <th>Class</th>
            <th>Message</th>
            <th>Request</th>
          </tr>
        </thead>
        <tbody>
          {errors.map((row) => (
            <tr key={row.id}>
              <td>{row.route}</td>
              <td>{row.release}</td>
              <td>{row.errorClass}</td>
              <td>{row.message}</td>
              <td>{row.requestId}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <h2>Latency</h2>
      <table>
        <thead>
          <tr>
            <th>Route</th>
            <th>p50</th>
            <th>p95</th>
            <th>p99</th>
            <th>Count</th>
          </tr>
        </thead>
        <tbody>
          {metrics.map((row) => (
            <tr key={`${row.bucket}-${row.route}`}>
              <td>{row.route}</td>
              <td>{row.p50}</td>
              <td>{row.p95}</td>
              <td>{row.p99}</td>
              <td>{row.count}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <h2>Ingest</h2>
      <table>
        <thead>
          <tr>
            <th>Source</th>
            <th>Rows</th>
            <th>Duration ms</th>
            <th>Failures</th>
          </tr>
        </thead>
        <tbody>
          {ingest.map((row) => (
            <tr key={row.source}>
              <td>{row.source}</td>
              <td>{row.rows}</td>
              <td>{row.durationMs}</td>
              <td>{row.failures}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <h2>SLOs</h2>
      <table>
        <thead>
          <tr>
            <th>Rule</th>
            <th>State</th>
            <th>Detail</th>
          </tr>
        </thead>
        <tbody>
          {signals.map((row) => (
            <tr key={row.rule}>
              <td>{row.rule}</td>
              <td>{sloStateLabel(row)}</td>
              <td>{row.detail}</td>
            </tr>
          ))}
          {openAlerts.map((row) => (
            <tr key={row.id}>
              <td>{row.rule}</td>
              <td>{row.state}</td>
              <td>{row.detail}</td>
            </tr>
          ))}
          {records.abandoned.map((row) => (
            <tr key={row.id}>
              <td>{row.rule}</td>
              <td>abandoned</td>
              <td>{row.detail}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <h2>Funnel</h2>
      <table>
        <thead>
          <tr>
            <th>Date</th>
            <th>Board</th>
            <th>Date selected</th>
            <th>Trace</th>
            <th>Card</th>
            <th>Report</th>
          </tr>
        </thead>
        <tbody>
          {view.daily.map((day) => (
            <tr key={day.date}>
              <td>{day.date}</td>
              <td>{day.counts.board_viewed}</td>
              <td>{day.counts.date_selected}</td>
              <td>{day.counts.trace_opened}</td>
              <td>{day.counts.card_exported}</td>
              <td>{day.counts.wrong_number_reported}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p>
        {view.ratios
          .map((step) => `${step.from} to ${step.to}: ${step.ratio === null ? "none" : step.ratio}`)
          .join(". ")}
      </p>
    </main>
  );
}
