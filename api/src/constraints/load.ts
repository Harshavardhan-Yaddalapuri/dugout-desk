import { existsSync } from "node:fs";
import path from "node:path";
import { repoRoot } from "../paths.js";
import type { PitcherConstraint } from "../rules/constraint.js";

export function resolveConstraintFile(
  file: string,
  env: NodeJS.ProcessEnv = process.env,
  cwd = process.cwd(),
): string {
  if (path.isAbsolute(file)) {
    return file;
  }
  const invoke = env.INIT_CWD;
  if (invoke) {
    const fromInvoke = path.resolve(invoke, file);
    if (existsSync(fromInvoke)) {
      return fromInvoke;
    }
  }
  const fromRoot = path.resolve(repoRoot(), file);
  if (existsSync(fromRoot)) {
    return fromRoot;
  }
  return path.resolve(cwd, file);
}

export async function upsertConstraints(
  pool: { query: (sql: string, values?: unknown[]) => Promise<unknown> },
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
