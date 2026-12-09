import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import type pg from "pg";

export async function migrate(
  pool: pg.Pool,
  direction: "up" | "down",
  dir: string,
): Promise<string[]> {
  await pool.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
    version text PRIMARY KEY,
    applied_at timestamptz NOT NULL DEFAULT now()
  )`);
  const versions = (await readdir(dir))
    .filter((name) => name.endsWith(".up.sql"))
    .map((name) => name.slice(0, -".up.sql".length))
    .sort();
  const applied = new Set(
    (await pool.query<{ version: string }>("SELECT version FROM schema_migrations")).rows.map(
      (row) => row.version,
    ),
  );
  const order = direction === "up" ? versions : [...versions].reverse();
  const ran: string[] = [];
  for (const version of order) {
    if (direction === "up" && applied.has(version)) {
      continue;
    }
    if (direction === "down" && !applied.has(version)) {
      continue;
    }
    const sql = await readFile(path.join(dir, `${version}.${direction}.sql`), "utf8");
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(sql);
      if (direction === "up") {
        await client.query("INSERT INTO schema_migrations (version) VALUES ($1)", [version]);
      } else {
        await client.query("DELETE FROM schema_migrations WHERE version = $1", [version]);
      }
      await client.query("COMMIT");
      ran.push(version);
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }
  return ran;
}
