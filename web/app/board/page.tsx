import { CLUB_TEAM_ID, DESK_BOARD_DATE } from "@dugout-desk/api/config";
import type { TraceHit } from "@dugout-desk/api/rules";
import {
  boardRows,
  defaultRules,
  freshness,
  resolveAsOf,
  traceAppearances,
} from "@dugout-desk/api/rules";
import { loadBoardPitchers, loadHeaderGames } from "../../lib/desk";
import styles from "../board.module.css";
import { BoardTable } from "../board-table";

export const dynamic = "force-dynamic";

const METRICS = ["daysRest", "pitches3d", "pitches7d", "battersFaced3d", "battersFaced7d"] as const;

export default async function BoardPage() {
  const [loaded, games] = await Promise.all([
    loadBoardPitchers(DESK_BOARD_DATE),
    loadHeaderGames(DESK_BOARD_DATE),
  ]);
  const asOf = resolveAsOf(DESK_BOARD_DATE, CLUB_TEAM_ID, games);
  const rows = boardRows(loaded.pitchers, asOf, defaultRules);
  const traces: Record<string, TraceHit[]> = {};
  for (const row of rows) {
    const pitcher = loaded.pitchers.find((item) => item.personId === row.personId);
    if (!pitcher) {
      continue;
    }
    for (const metric of METRICS) {
      const ids = row.appearanceIds[metric];
      if (ids.length === 0) {
        continue;
      }
      traces[`${row.personId}:${metric}`] = traceAppearances(pitcher, ids);
    }
  }
  const generatedAt = loaded.stamp?.finishedAt ?? new Date().toISOString();
  const stamp = freshness({ generatedAt, now: new Date().toISOString() });
  const label = loaded.stamp?.label ?? "fixtures";
  return (
    <main>
      <h1>Bullpen {DESK_BOARD_DATE}</h1>
      <p>
        <a href="/scorecard">Scorecard</a>
      </p>
      <p className={styles.stamp}>
        {label}, generated {generatedAt}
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
