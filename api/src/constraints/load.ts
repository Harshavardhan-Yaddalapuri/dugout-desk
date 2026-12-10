import type pg from "pg";
import type { PitcherConstraint } from "../rules/constraint.js";

export async function upsertConstraints(
  pool: pg.Pool,
  rows: readonly PitcherConstraint[],
): Promise<number> {
  for (const row of rows) {
    await pool.query(
      `INSERT INTO pitcher_constraints (
         id, person_id, kind, value, window_days, starts_on, ends_on, reason, source
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
       ON CONFLICT (id) DO UPDATE SET
         person_id = EXCLUDED.person_id,
         kind = EXCLUDED.kind,
         value = EXCLUDED.value,
         window_days = EXCLUDED.window_days,
         starts_on = EXCLUDED.starts_on,
         ends_on = EXCLUDED.ends_on,
         reason = EXCLUDED.reason,
         source = EXCLUDED.source`,
      [
        row.id,
        row.personId,
        row.kind,
        row.value,
        row.windowDays,
        row.startsOn,
        row.endsOn,
        row.reason,
        row.source,
      ],
    );
  }
  return rows.length;
}
