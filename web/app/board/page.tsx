import path from "node:path";
import { loadBoard } from "@dugout-desk/api/gameday";
import type { TraceHit } from "@dugout-desk/api/rules";
import { boardRows, defaultRules, freshness, traceAppearances } from "@dugout-desk/api/rules";
import styles from "../board.module.css";
import { BoardTable } from "../board-table";

export const dynamic = "force-dynamic";

export default function BoardPage() {
  const board = loadBoard(path.join(process.cwd(), "..", "fixtures"));
  const rows = boardRows(board.pitchers, { date: board.asOf }, defaultRules);
  const traces: Record<string, TraceHit[]> = {};
  const metrics = [
    "daysRest",
    "pitches3d",
    "pitches7d",
    "battersFaced3d",
    "battersFaced7d",
  ] as const;
  for (const row of rows) {
    const pitcher = board.pitchers.find((item) => item.personId === row.personId);
    if (!pitcher) {
      continue;
    }
    for (const metric of metrics) {
      const ids = row.appearanceIds[metric];
      if (ids.length === 0) {
        continue;
      }
      traces[`${row.personId}:${metric}`] = traceAppearances(pitcher, ids);
    }
  }
  const stamp = freshness({ generatedAt: board.generatedAt, now: new Date().toISOString() });
  return (
    <main>
      <h1>Bullpen {board.asOf}</h1>
      <p className={styles.stamp}>
        {board.dataVersion}, generated {board.generatedAt}
      </p>
      {stamp.banner ? (
        <p className={styles.banner} role="status">
          {stamp.banner}
        </p>
      ) : null}
      <BoardTable rows={rows} traces={traces} />
    </main>
  );
}
