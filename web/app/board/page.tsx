import path from "node:path";
import { loadBoard } from "@dugout-desk/api/gameday";
import { boardRows, defaultRules, freshness } from "@dugout-desk/api/rules";
import styles from "../board.module.css";
import { BoardTable } from "../board-table";

export const dynamic = "force-dynamic";

export default function BoardPage() {
  const board = loadBoard(path.join(process.cwd(), "..", "fixtures"));
  const rows = boardRows(board.pitchers, { date: board.asOf }, defaultRules);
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
      <BoardTable rows={rows} />
    </main>
  );
}
