import type pg from "pg";
import { LIST_ROW_CAP } from "../config.js";

export type RunStatus = "ok" | "failed" | "running";

export type IngestRunRow = {
  id: number;
  source: string;
  startedAt: string;
  finishedAt: string | null;
  status: RunStatus;
  rows: number | null;
  errorClass: string | null;
};

export interface IngestRunStore {
  start(input: { source: string; startedAt: string; date: string }): Promise<number>;
  finish(input: {
    id: number;
    finishedAt: string;
    status: "ok" | "failed";
    rows: number;
    errorClass: string | null;
  }): Promise<void>;
  latest(): Promise<IngestRunRow | null>;
  lastOk(): Promise<IngestRunRow | null>;
  oldestRunning(): Promise<IngestRunRow | null>;
  since(at: string): Promise<IngestRunRow[]>;
  get(id: number): Promise<IngestRunRow | null>;
}

export class MemoryIngestRunStore implements IngestRunStore {
  readonly rows: IngestRunRow[] = [];
  private nextId = 1;

  async start(input: { source: string; startedAt: string; date: string }): Promise<number> {
    const id = this.nextId;
    this.nextId += 1;
    this.rows.push({
      id,
      source: input.source,
      startedAt: input.startedAt,
      finishedAt: null,
      status: "running",
      rows: null,
      errorClass: null,
    });
    return id;
  }

  async finish(input: {
    id: number;
    finishedAt: string;
    status: "ok" | "failed";
    rows: number;
    errorClass: string | null;
  }): Promise<void> {
    const row = this.rows.find((item) => item.id === input.id);
    if (!row) {
      throw new Error(`unknown ingest run ${input.id}`);
    }
    row.finishedAt = input.finishedAt;
    row.status = input.status;
    row.rows = input.rows;
    row.errorClass = input.errorClass;
  }

  async latest(): Promise<IngestRunRow | null> {
    return newest(this.rows);
  }

  async lastOk(): Promise<IngestRunRow | null> {
    return newest(this.rows.filter((row) => row.status === "ok" && row.finishedAt !== null));
  }

  async oldestRunning(): Promise<IngestRunRow | null> {
    const running = this.rows
      .filter((row) => row.status === "running" && row.startedAt)
      .sort((left, right) => left.startedAt.localeCompare(right.startedAt));
    const row = running[0];
    return row ? { ...row } : null;
  }

  async get(id: number): Promise<IngestRunRow | null> {
    const row = this.rows.find((item) => item.id === id);
    return row ? { ...row } : null;
  }

  async since(at: string): Promise<IngestRunRow[]> {
    return this.rows.filter((row) => stamp(row) >= at).map((row) => ({ ...row }));
  }
}

function newest(rows: readonly IngestRunRow[]): IngestRunRow | null {
  const sorted = [...rows].sort((left, right) => stamp(right).localeCompare(stamp(left)));
  const row = sorted[0];
  return row ? { ...row } : null;
}

function stamp(row: IngestRunRow): string {
  return row.finishedAt ?? row.startedAt;
}

type RunSql = {
  id: string | number;
  source: string | null;
  started_at: Date | null;
  finished_at: Date | null;
  status: RunStatus;
  rows: number | null;
  error_class: string | null;
};

export class PostgresIngestRunStore implements IngestRunStore {
  constructor(private readonly pool: pg.Pool) {}

  async start(input: { source: string; startedAt: string; date: string }): Promise<number> {
    const result = await this.pool.query<{ id: string }>(
      `INSERT INTO ingest_runs (
         kind, source, from_date, to_date, started_at, finished_at, ok, status
       ) VALUES ('refresh', $1, $2, $2, $3, NULL, false, 'running')
       RETURNING id`,
      [input.source, input.date, input.startedAt],
    );
    const id = result.rows[0]?.id;
    if (id === undefined) {
      throw new Error("ingest run id missing");
    }
    return Number(id);
  }

  async finish(input: {
    id: number;
    finishedAt: string;
    status: "ok" | "failed";
    rows: number;
    errorClass: string | null;
  }): Promise<void> {
    await this.pool.query(
      `UPDATE ingest_runs
       SET finished_at = $2, ok = $3, status = $4, rows = $5, error_class = $6
       WHERE id = $1`,
      [
        input.id,
        input.finishedAt,
        input.status === "ok",
        input.status,
        input.rows,
        input.errorClass,
      ],
    );
  }

  async latest(): Promise<IngestRunRow | null> {
    const result = await this.pool.query<RunSql>(
      `SELECT id, source, started_at, finished_at, status, rows, error_class
       FROM ingest_runs
       ORDER BY COALESCE(finished_at, started_at) DESC
       LIMIT 1`,
    );
    return mapRun(result.rows[0]);
  }

  async lastOk(): Promise<IngestRunRow | null> {
    const result = await this.pool.query<RunSql>(
      `SELECT id, source, started_at, finished_at, status, rows, error_class
       FROM ingest_runs
       WHERE status = 'ok' AND finished_at IS NOT NULL
       ORDER BY finished_at DESC
       LIMIT 1`,
    );
    return mapRun(result.rows[0]);
  }

  async oldestRunning(): Promise<IngestRunRow | null> {
    const result = await this.pool.query<RunSql>(
      `SELECT id, source, started_at, finished_at, status, rows, error_class
       FROM ingest_runs
       WHERE status = 'running' AND started_at IS NOT NULL
       ORDER BY started_at ASC
       LIMIT 1`,
    );
    return mapRun(result.rows[0]);
  }

  async get(id: number): Promise<IngestRunRow | null> {
    const result = await this.pool.query<RunSql>(
      `SELECT id, source, started_at, finished_at, status, rows, error_class
       FROM ingest_runs
       WHERE id = $1
       LIMIT 1`,
      [id],
    );
    return mapRun(result.rows[0]);
  }

  async since(at: string): Promise<IngestRunRow[]> {
    const result = await this.pool.query<RunSql>(
      `SELECT id, source, started_at, finished_at, status, rows, error_class
       FROM ingest_runs
       WHERE COALESCE(finished_at, started_at) >= $1
       ORDER BY COALESCE(finished_at, started_at)
       LIMIT ${LIST_ROW_CAP}`,
      [at],
    );
    return result.rows.flatMap((row) => {
      const mapped = mapRun(row);
      return mapped ? [mapped] : [];
    });
  }
}

function mapRun(row: RunSql | undefined): IngestRunRow | null {
  if (!row) {
    return null;
  }
  return {
    id: Number(row.id),
    source: row.source ?? "",
    startedAt: row.started_at ? row.started_at.toISOString() : "",
    finishedAt: row.finished_at ? row.finished_at.toISOString() : null,
    status: row.status,
    rows: row.rows,
    errorClass: row.error_class,
  };
}
