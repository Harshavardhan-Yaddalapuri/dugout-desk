import { boardCacheKey, loadCached } from "@dugout-desk/api/board-cache";
import { CLUB_TEAM_ID, DESK_BOARD_DATE } from "@dugout-desk/api/config";
import { requestContext } from "@dugout-desk/api/observe";
import type { TraceHit } from "@dugout-desk/api/rules";
import {
  boardRows,
  type ChangeRow,
  defaultRules,
  refreshBanner,
  resolveAsOf,
  traceAppearances,
} from "@dugout-desk/api/rules";
import { isTimeoutFailure, markStatementTimeout } from "@dugout-desk/api/timeout";
import { headers } from "next/headers";
import {
  loadBoardPitchers,
  loadBoardViewStamp,
  loadConstraints,
  loadHeaderGames,
  loadIngestStamp,
  loadStuffLines,
  loadWhatChanged,
} from "../../lib/desk";
import { BeaconOnMount } from "../beacon";
import styles from "../board.module.css";
import { BoardTable } from "../board-table";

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
  try {
    return await requestContext.run({ requestId }, () => boardView());
  } catch (error) {
    if (isTimeoutFailure(error)) {
      markStatementTimeout(requestId);
    }
    throw error;
  }
}

type BoardModel = {
  key: string;
  rows: ReturnType<typeof boardRows>;
  traces: Record<string, TraceHit[]>;
  stuff: Record<number, string>;
  changed: Awaited<ReturnType<typeof loadWhatChanged>>;
  asOfGamePk: number | null;
  generatedAt: string;
  lastOkAt: string | null;
  latestFailed: boolean;
  label: string;
};

async function boardModel(): Promise<BoardModel> {
  const key = boardCacheKey(await loadBoardViewStamp());
  return loadCached(key, async () => {
    const [loaded, games, constraints] = await Promise.all([
      loadBoardPitchers(DESK_BOARD_DATE),
      loadHeaderGames(DESK_BOARD_DATE),
      loadConstraints(DESK_BOARD_DATE),
    ]);
    const dataKey = boardCacheKey(loaded.boardRefreshedAt ?? key);
    return buildBoardModel(loaded, games, constraints, dataKey);
  });
}

async function buildBoardModel(
  loaded: Awaited<ReturnType<typeof loadBoardPitchers>>,
  games: Awaited<ReturnType<typeof loadHeaderGames>>,
  constraints: Awaited<ReturnType<typeof loadConstraints>>,
  key: string,
): Promise<BoardModel> {
  const asOf = resolveAsOf(DESK_BOARD_DATE, CLUB_TEAM_ID, games);
  const rows = boardRows(loaded.pitchers, asOf, defaultRules, { constraints });
  const [stuff, changed] = await Promise.all([
    loadStuffLines(DESK_BOARD_DATE, loaded.pitchers),
    loadWhatChanged(DESK_BOARD_DATE, rows),
  ]);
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
  const model: BoardModel = {
    key,
    rows,
    traces,
    stuff,
    changed,
    asOfGamePk: asOf.gamePk ?? null,
    generatedAt: loaded.stamp?.finishedAt ?? new Date().toISOString(),
    lastOkAt: loaded.stamp?.lastOkAt ?? null,
    latestFailed: loaded.stamp?.status === "failed",
    label: loaded.stamp?.label ?? "fixtures",
  };
  return model;
}

async function boardView() {
  const [model, stamp] = await Promise.all([boardModel(), loadIngestStamp()]);
  const banner = refreshBanner({
    now: new Date().toISOString(),
    lastOkAt: stamp?.lastOkAt ?? model.lastOkAt,
    latestFailed: stamp ? stamp.status === "failed" : model.latestFailed,
  });
  const label = stamp?.label ?? model.label;
  const generatedAt = stamp?.finishedAt ?? model.generatedAt;
  const rows = model.rows;
  const traces = model.traces;
  const stuff = model.stuff;
  const changed = model.changed;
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
        gamePk={model.asOfGamePk}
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
