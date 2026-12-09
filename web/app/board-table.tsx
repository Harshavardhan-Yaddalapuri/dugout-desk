import type { BoardRow } from "@dugout-desk/api/rules";
import styles from "./board.module.css";

export function BoardTable({ rows }: { rows: BoardRow[] }) {
  return (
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
            <td>{row.daysRest === null ? "none" : row.daysRest}</td>
            <td>{row.lastAppearance ?? "none"}</td>
            <td>{windowText(row.pitches3d, row.appearanceIds.pitches3d.length, 3)}</td>
            <td>{windowText(row.pitches7d, row.appearanceIds.pitches7d.length, 7)}</td>
            <td>{windowText(row.battersFaced3d, row.appearanceIds.battersFaced3d.length, 3)}</td>
            <td>{windowText(row.battersFaced7d, row.appearanceIds.battersFaced7d.length, 7)}</td>
            <td>{row.reasons.join("; ")}</td>
            <td>
              <span className={styles.chip}>{row.confidence}</span>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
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
