import type pg from "pg";

export async function refreshBoardView(pool: pg.Pool): Promise<void> {
  await pool.query("REFRESH MATERIALIZED VIEW CONCURRENTLY board_appearances");
}

export async function readBoardViewStamp(pool: pg.Pool): Promise<string | null> {
  const view = await pool.query<{ refreshed_at: Date }>(
    "SELECT refreshed_at FROM board_appearances LIMIT 1",
  );
  const fromView = view.rows[0]?.refreshed_at;
  return fromView ? fromView.toISOString() : null;
}
