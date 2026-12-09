"use client";

import type { BoardRow, TraceHit } from "@dugout-desk/api/rules";
import { useState } from "react";
import styles from "./board.module.css";

export function BoardTable({
  rows,
  traces,
}: {
  rows: BoardRow[];
  traces: Record<string, TraceHit[]>;
}) {
  const [openKey, setOpenKey] = useState<string | null>(null);
  const openHits = openKey ? (traces[openKey] ?? []) : [];
  const openRow = rows.find((row) => openKey?.startsWith(`${row.personId}:`));
  const metric = openKey?.slice(openKey.indexOf(":") + 1);
  return (
    <>
      <table className={styles.table}>
        <thead>
          <tr>
            <th>Pitcher</th>
            <th>State</th>
            <th>Rest</th>
            <th>Last</th>
            <th>Pitches 3d</th>
            <th>Pitches 7d</th>
            <th>Batters 3d</th>
            <th>Batters 7d</th>
            <th>Reason</th>
            <th>Confidence</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.personId} data-person={row.personId}>
              <td>{row.name}</td>
              <td>{row.state}</td>
              <Cell
                label={row.daysRest === null ? "none" : String(row.daysRest)}
                traceKey={`${row.personId}:daysRest`}
                traces={traces}
                onOpen={setOpenKey}
              />
              <td>{row.lastAppearance ?? "none"}</td>
              <Cell
                label={windowText(row.pitches3d, row.appearanceIds.pitches3d.length, 3)}
                traceKey={`${row.personId}:pitches3d`}
                traces={traces}
                onOpen={setOpenKey}
              />
              <Cell
                label={windowText(row.pitches7d, row.appearanceIds.pitches7d.length, 7)}
                traceKey={`${row.personId}:pitches7d`}
                traces={traces}
                onOpen={setOpenKey}
              />
              <Cell
                label={windowText(row.battersFaced3d, row.appearanceIds.battersFaced3d.length, 3)}
                traceKey={`${row.personId}:battersFaced3d`}
                traces={traces}
                onOpen={setOpenKey}
              />
              <Cell
                label={windowText(row.battersFaced7d, row.appearanceIds.battersFaced7d.length, 7)}
                traceKey={`${row.personId}:battersFaced7d`}
                traces={traces}
                onOpen={setOpenKey}
              />
              <td>{row.reasons.join("; ")}</td>
              <td>
                <span className={styles.chip}>{row.confidence}</span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {openKey ? (
        <dialog className={styles.drawer} open aria-label="Appearances">
          <h2>Appearances</h2>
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
          <button type="button" onClick={() => setOpenKey(null)}>
            Close
          </button>
        </dialog>
      ) : null}
    </>
  );
}

function Cell({
  label,
  traceKey,
  traces,
  onOpen,
}: {
  label: string;
  traceKey: string;
  traces: Record<string, TraceHit[]>;
  onOpen: (key: string) => void;
}) {
  const hits = traces[traceKey] ?? [];
  if (hits.length === 0 || (!/^\d+$/.test(label) && label !== "incomplete")) {
    return <td>{label}</td>;
  }
  return (
    <td>
      <button
        type="button"
        data-metric={traceKey.slice(traceKey.indexOf(":") + 1)}
        onClick={() => onOpen(traceKey)}
      >
        {label}
      </button>
    </td>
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
