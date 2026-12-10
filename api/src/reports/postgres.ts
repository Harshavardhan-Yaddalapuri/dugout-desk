import type pg from "pg";
import { LIST_ROW_CAP } from "../config.js";
import type { ReportRow, ReportStore } from "./report.js";

export class PostgresReportStore implements ReportStore {
  constructor(private readonly pool: pg.Pool) {}

  async insert(row: ReportRow): Promise<void> {
    await this.pool.query(
      `INSERT INTO reports (id, cell_path, note, value_shown, created_at)
       VALUES ($1, $2, $3, $4, $5)`,
      [row.id, row.cellPath, row.note, row.valueShown, row.createdAt],
    );
  }

  async list(): Promise<ReportRow[]> {
    const result = await this.pool.query<{
      id: string;
      cell_path: string;
      note: string | null;
      value_shown: string;
      created_at: Date;
    }>(
      `SELECT id, cell_path, note, value_shown, created_at
       FROM reports
       ORDER BY created_at DESC, id
       LIMIT ${LIST_ROW_CAP}`,
    );
    return result.rows.map((row) => ({
      id: row.id,
      cellPath: row.cell_path,
      note: row.note,
      valueShown: row.value_shown,
      createdAt: new Date(row.created_at).toISOString(),
    }));
  }
}
