import type pg from "pg";

export async function refreshBoardView(pool: pg.Pool): Promise<void> {
  await pool.query("REFRESH MATERIALIZED VIEW CONCURRENTLY board_appearances");
}
