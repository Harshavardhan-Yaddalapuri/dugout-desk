import type pg from "pg";

export async function refreshBoardView(pool: pg.Pool): Promise<void> {
  await pool.query("UPDATE board_refresh SET refreshed_at = clock_timestamp() WHERE id = true");
  await pool.query("REFRESH MATERIALIZED VIEW CONCURRENTLY board_appearances");
}

export async function readBoardViewStamp(pool: pg.Pool): Promise<string | null> {
  const view = await pool.query<{ refreshed_at: Date }>(
    "SELECT refreshed_at FROM board_appearances LIMIT 1",
  );
  const fromView = view.rows[0]?.refreshed_at;
  if (fromView) {
    return fromView.toISOString();
  }
  const table = await pool.query<{ refreshed_at: Date }>(
    "SELECT refreshed_at FROM board_refresh WHERE id = true",
  );
  const fromTable = table.rows[0]?.refreshed_at;
  return fromTable ? fromTable.toISOString() : null;
}
