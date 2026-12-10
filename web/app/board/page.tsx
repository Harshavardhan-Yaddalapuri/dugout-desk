import { CLUB_TEAM_ID, DESK_BOARD_DATE } from "@dugout-desk/api/config";
import { logRequest, recordSample, requestContext } from "@dugout-desk/api/observe";
import type { TraceHit } from "@dugout-desk/api/rules";
import {
  boardRows,
  type ChangeRow,
  defaultRules,
  refreshBanner,
  resolveAsOf,
  traceAppearances,
} from "@dugout-desk/api/rules";
import { headers } from "next/headers";
import {
  loadBoardPitchers,
  loadConstraints,
  loadHeaderGames,
  loadStuffLines,
  loadWhatChanged,
} from "../../lib/desk";
import styles from "../board.module.css";
import { BoardTable } from "../board-table";
import { BeaconOnMount } from "../beacon";

export const dynamic = "force-dynamic";

const METRICS = ["daysRest", "pitches3d", "pitches7d", "battersFaced3d", "battersFaced7d"] as const;

function ChangeList({ rows, bucket }: { rows: readonly ChangeRow[]; bucket: ChangeRow["bucket"] }) {
  const mine = rows.filter((row) => row.bucket === bucket);
  if (mine.length === 0) {
    return <p>None.</p>;
  }
  return (
    <ul>
      {mine.map((row) => (
        <li key={`${row.bucket}-${row.personId}`}>
          {row.name}: {row.reason}
        </li>
      ))}
    </ul>
  );
}

export default async function BoardPage() {
  const headerList = await headers();
  const requestId = headerList.get("x-request-id") ?? "missing";
  const started = Date.now();
  return requestContext.run({ requestId }, async () => {
    const view = await boardView();
    const ms = Date.now() - started;
    logRequest({ msg: "request", requestId, route: "/board", ms, status: 200 });
    recordSample({ route: "/board", ms, error: false, at: Date.now() });
    return view;
  });
}

async function boardView() {
  const [loaded, games] = await Promise.all([
    loadBoardPitchers(DESK_BOARD_DATE),
    loadHeaderGames(DESK_BOARD_DATE),
  ]);
  const asOf = resolveAsOf(DESK_BOARD_DATE, CLUB_TEAM_ID, games);
  const constraints = await loadConstraints(DESK_BOARD_DATE);
  const rows = boardRows(loaded.pitchers, asOf, defaultRules, { constraints });
  const stuff = await loadStuffLines(DESK_BOARD_DATE, loaded.pitchers);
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
  const changed = await loadWhatChanged(DESK_BOARD_DATE, rows);
  const generatedAt = loaded.stamp?.finishedAt ?? new Date().toISOString();
  const banner = refreshBanner({
    now: new Date().toISOString(),
    lastOkAt: loaded.stamp?.lastOkAt ?? null,
    latestFailed: loaded.stamp?.status === "failed",
  });
  const label = loaded.stamp?.label ?? "fixtures";
  return (
    <main>
      <BeaconOnMount name="board_viewed" />
      <h1>Bullpen {DESK_BOARD_DATE}</h1>
      <p>
        <a href="/scorecard">Scorecard</a> <a href="/how">How this is computed</a>
      </p>
      <p className={styles.stamp}>
        {label}, generated {generatedAt}
      </p>
      {banner ? (
        <p className={styles.banner} role="status">
          {banner}
        </p>
      ) : null}
      <section aria-label="What changed">
        <h2>What changed</h2>
        <p>
          {changed.previousDate ? `Compared with ${changed.previousDate}.` : "No previous game."}
        </p>
        <h3>More available</h3>
        <ChangeList rows={changed.rows} bucket="more" />
        <h3>Less available</h3>
        <ChangeList rows={changed.rows} bucket="less" />
        <h3>Roster changes</h3>
        <ChangeList rows={changed.rows} bucket="roster" />
      </section>
      <BoardTable
        rows={rows}
        traces={traces}
        date={DESK_BOARD_DATE}
        stuff={stuff}
        gamePk={asOf.gamePk ?? null}
      />
      <nav className={styles.mobileNav} aria-label="Dugout">
        <a href="/board">Board</a>
        <a href="/matchup?date=2024-06-18&gamePk=618">Matchup</a>
        <a href="/scorecard">Scorecard</a>
        <a href="/how">How</a>
        <a href="/roster?date=2024-06-18">Roster</a>
      </nav>
    </main>
  );
}
