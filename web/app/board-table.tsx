"use client";

import type { BoardRow, TraceHit } from "@dugout-desk/api/rules";
import { BOARD_FIELDS, reportableLabel } from "@dugout-desk/api/rules";
import { useState } from "react";
import { beaconEvent } from "../lib/event";
import styles from "./board.module.css";

export function BoardTable({
  rows,
  traces,
  date,
  stuff,
  gamePk,
}: {
  rows: BoardRow[];
  traces: Record<string, TraceHit[]>;
  date: string;
  stuff: Record<number, string>;
  gamePk: number | null;
}) {
  const [openKey, setOpenKey] = useState<string | null>(null);
  const openHits = openKey ? (traces[openKey] ?? []) : [];
  const openRow = rows.find((row) => openKey?.startsWith(`${row.personId}:`));
  const metric = openKey?.slice(openKey.indexOf(":") + 1);
  return (
    <>
      <ul className={styles.cards}>
        {rows.map((row) => (
          <li key={row.personId} className={styles.card} data-card={row.personId}>
            <p className={styles.cardName}>
              {row.name} <CostLink row={row} date={date} gamePk={gamePk} />
            </p>
            <span className={styles.chip}>{row.state}</span>
            <p>{row.reasons.join("; ") || "No limiting rule."}</p>
            <p>Pitches 3d {windowText(row.pitches3d, row.appearanceIds.pitches3d.length, 3)}</p>
            <p>Pitches 7d {windowText(row.pitches7d, row.appearanceIds.pitches7d.length, 7)}</p>
            <p>Rest {row.daysRest === null ? "none" : String(row.daysRest)}</p>
            <p>Stuff {stuff[row.personId] ?? "not enough outings"}</p>
            <div className={styles.cardActions}>
              <CardActions row={row} date={date} onOpen={setOpenKey} />
            </div>
          </li>
        ))}
      </ul>
      <table className={styles.table}>
        <thead>
          <tr>
            {BOARD_FIELDS.map((field) => (
              <th key={field}>{field}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.personId} data-person={row.personId}>
              <td>
                {row.name} <CostLink row={row} date={date} gamePk={gamePk} />
              </td>
              <td>{row.state}</td>
              <Cell
                label={row.daysRest === null ? "none" : String(row.daysRest)}
                traceKey={`${row.personId}:daysRest`}
                reportable={reportableLabel(row, "daysRest")}
                cellPath={`${date}/${row.personId}/daysRest`}
                traces={traces}
                onOpen={setOpenKey}
              />
              <td>{row.lastAppearance ?? "none"}</td>
              <Cell
                label={windowText(row.pitches3d, row.appearanceIds.pitches3d.length, 3)}
                traceKey={`${row.personId}:pitches3d`}
                reportable={reportableLabel(row, "pitches3d")}
                cellPath={`${date}/${row.personId}/pitches3d`}
                traces={traces}
                onOpen={setOpenKey}
              />
              <Cell
                label={windowText(row.pitches7d, row.appearanceIds.pitches7d.length, 7)}
                traceKey={`${row.personId}:pitches7d`}
                reportable={reportableLabel(row, "pitches7d")}
                cellPath={`${date}/${row.personId}/pitches7d`}
                traces={traces}
                onOpen={setOpenKey}
              />
              <Cell
                label={windowText(row.battersFaced3d, row.appearanceIds.battersFaced3d.length, 3)}
                traceKey={`${row.personId}:battersFaced3d`}
                reportable={reportableLabel(row, "battersFaced3d")}
                cellPath={`${date}/${row.personId}/battersFaced3d`}
                traces={traces}
                onOpen={setOpenKey}
              />
              <Cell
                label={windowText(row.battersFaced7d, row.appearanceIds.battersFaced7d.length, 7)}
                traceKey={`${row.personId}:battersFaced7d`}
                reportable={reportableLabel(row, "battersFaced7d")}
                cellPath={`${date}/${row.personId}/battersFaced7d`}
                traces={traces}
                onOpen={setOpenKey}
              />
              <td>{row.reasons.join("; ")}</td>
              <td>
                <span className={styles.chip}>{row.confidence}</span>
              </td>
              <td>{stuff[row.personId] ?? "not enough outings"}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {openKey ? (
        <dialog className={styles.drawer} open aria-label="Appearances">
          <h2>Appearances</h2>
          <p>
            Stuff{" "}
            {openRow ? (stuff[openRow.personId] ?? "not enough outings") : "not enough outings"}
          </p>
          <p>{openRow?.reasons.join("; ") || "No limiting rule."}</p>
          <ul>
            {openHits.map((hit) => (
              <li key={hit.id}>
                appearance {hit.id} on {hit.date}, {countText(hit.pitches)} pitches,{" "}
                {countText(hit.battersFaced)} batters faced
                <a href={hit.gamedayUrl}>MLB gameday {hit.gamePk}</a>
                <a href={hit.appUrl}>Game {hit.gamePk}</a>
              </li>
            ))}
          </ul>
          {metric === "daysRest" ? (
            <p>
              last pitched {openHits[0]?.date ?? "none"}, {openRow?.daysRest ?? "none"} days of rest
            </p>
          ) : (
            <>
              <p>{publishedTotal("pitches", openRow?.pitches3d, openRow?.pitches7d, metric)}</p>
              <p>
                {publishedTotal(
                  "batters faced",
                  openRow?.battersFaced3d,
                  openRow?.battersFaced7d,
                  metric,
                )}
              </p>
            </>
          )}
          {openKey && openRow ? (
            <ReportControl cellPath={`${date}/${openRow.personId}/${metric ?? ""}`} />
          ) : null}
          <button type="button" onClick={() => setOpenKey(null)}>
            Close
          </button>
        </dialog>
      ) : null}
    </>
  );
}

function CostLink({ row, date, gamePk }: { row: BoardRow; date: string; gamePk: number | null }) {
  if (row.state === "Down" || gamePk === null) {
    return null;
  }
  const href = `/cost?date=${date}&gamePk=${gamePk}&pitcher=${row.personId}&pitches=15`;
  return <a href={href}>cost</a>;
}

function CardActions({
  row,
  date,
  onOpen,
}: {
  row: BoardRow;
  date: string;
  onOpen: (key: string) => void;
}) {
  const metrics = [
    "daysRest",
    "pitches3d",
    "pitches7d",
    "battersFaced3d",
    "battersFaced7d",
  ] as const;
  return (
    <>
      {metrics.map((metric) => {
        const label = reportableLabel(row, metric);
        if (label === null) {
          return null;
        }
        return (
          <span key={metric}>
            <button
              type="button"
              data-metric={metric}
              onClick={() => onOpen(`${row.personId}:${metric}`)}
            >
              {label}
            </button>
            <ReportControl cellPath={`${date}/${row.personId}/${metric}`} />
          </span>
        );
      })}
    </>
  );
}

function Cell({
  label,
  traceKey,
  reportable,
  cellPath,
  traces,
  onOpen,
}: {
  label: string;
  traceKey: string;
  reportable: string | null;
  cellPath: string;
  traces: Record<string, TraceHit[]>;
  onOpen: (key: string) => void;
}) {
  const hits = traces[traceKey] ?? [];
  if (reportable === null || hits.length === 0) {
    return <td>{label}</td>;
  }
  return (
    <td>
      <button
        type="button"
        data-metric={traceKey.slice(traceKey.indexOf(":") + 1)}
        onClick={() => {
          const metric = traceKey.slice(traceKey.indexOf(":") + 1);
          beaconEvent("trace_opened", { metric });
          onOpen(traceKey);
        }}
      >
        {reportable}
      </button>
      <ReportControl cellPath={cellPath} />
    </td>
  );
}

function ReportControl({ cellPath }: { cellPath: string }) {
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const [status, setStatus] = useState<string | null>(null);
  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)}>
        Report
      </button>
    );
  }
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        const metric = cellPath.split("/")[2];
        if (metric) {
          beaconEvent("wrong_number_reported", { metric });
        }
        void fetch("/api/report", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ cellPath, note: note === "" ? undefined : note }),
        }).then((response) => {
          setStatus(response.status === 201 ? "saved" : `error ${response.status}`);
        });
      }}
    >
      <label>
        Note
        <input value={note} onChange={(event) => setNote(event.target.value)} />
      </label>
      <button type="submit">Send report</button>
      {status ? <span>{status}</span> : null}
    </form>
  );
}

function countText(value: number | null): string {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0) {
    return "incomplete";
  }
  return String(value);
}

function publishedTotal(
  label: string,
  threeDay: number | null | undefined,
  sevenDay: number | null | undefined,
  metric: string | undefined,
): string {
  const value = metric?.endsWith("7d") ? sevenDay : threeDay;
  if (value === null || value === undefined) {
    return `Total ${label} incomplete`;
  }
  return `Total ${label} ${value}`;
}

function windowText(value: number | null, count: number, days: number): string {
  if (count === 0) {
    return `no appearances in ${days} days`;
  }
  if (value === null) {
    return "incomplete";
  }
  return String(value);
}
