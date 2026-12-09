import type pg from "pg";
import type { ScorecardEntry } from "./score.js";

export async function upsertScorecard(
  pool: pg.Pool,
  entries: readonly ScorecardEntry[],
): Promise<number> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    for (const entry of entries) {
      await client.query(
        `INSERT INTO scorecard_entries (
           game_pk, person_id, as_of_date, verdict, driving_rule, appeared, pitches, outcome, rules_hash
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
         ON CONFLICT (game_pk, person_id, rules_hash) DO UPDATE SET
           as_of_date = EXCLUDED.as_of_date,
           verdict = EXCLUDED.verdict,
           driving_rule = EXCLUDED.driving_rule,
           appeared = EXCLUDED.appeared,
           pitches = EXCLUDED.pitches,
           outcome = EXCLUDED.outcome`,
        [
          entry.gamePk,
          entry.personId,
          entry.asOfDate,
          entry.verdict,
          entry.drivingRule,
          entry.appeared,
          entry.pitches,
          entry.outcome,
          entry.rulesHash,
        ],
      );
    }
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
  return entries.length;
}

export async function countScorecard(pool: pg.Pool): Promise<number> {
  const result = await pool.query<{ n: number }>(
    "SELECT count(*)::int AS n FROM scorecard_entries",
  );
  return result.rows[0]?.n ?? 0;
}
