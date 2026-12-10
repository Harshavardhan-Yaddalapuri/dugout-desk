import type pg from "pg";
import { scrubMessage } from "./text.js";

export type ErrorRow = {
  id: string;
  at: string;
  release: string;
  route: string;
  errorClass: string;
  message: string;
  requestId: string;
};

export interface ErrorStore {
  insert(row: ErrorRow): Promise<void>;
  since(at: string): Promise<ErrorRow[]>;
  prune(before: string): Promise<void>;
}

export type MetricRow = {
  bucket: string;
  route: string;
  count: number;
  errorCount: number;
  p50: number;
  p95: number;
  p99: number;
};

export interface MetricsStore {
  upsert(row: MetricRow): Promise<void>;
  since(at: string): Promise<MetricRow[]>;
  prune(before: string): Promise<void>;
}

export class MemoryErrorStore implements ErrorStore {
  readonly rows: ErrorRow[] = [];

  async insert(row: ErrorRow): Promise<void> {
    this.rows.push(row);
  }

  async since(at: string): Promise<ErrorRow[]> {
    return this.rows.filter((row) => row.at >= at);
  }

  async prune(before: string): Promise<void> {
    const kept = this.rows.filter((row) => row.at >= before);
    this.rows.splice(0, this.rows.length, ...kept);
  }
}

export class MemoryMetricsStore implements MetricsStore {
  readonly rows: MetricRow[] = [];

  async upsert(row: MetricRow): Promise<void> {
    const index = this.rows.findIndex(
      (item) => item.bucket === row.bucket && item.route === row.route,
    );
    if (index >= 0) {
      this.rows[index] = row;
      return;
    }
    this.rows.push(row);
  }

  async since(at: string): Promise<MetricRow[]> {
    return this.rows.filter((row) => row.bucket >= at);
  }

  async prune(before: string): Promise<void> {
    const kept = this.rows.filter((row) => row.bucket >= before);
    this.rows.splice(0, this.rows.length, ...kept);
  }
}

export class PostgresErrorStore implements ErrorStore {
  constructor(private readonly pool: pg.Pool) {}

  async insert(row: ErrorRow): Promise<void> {
    await this.pool.query(
      `INSERT INTO errors (id, at, release, route, error_class, message, request_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [row.id, row.at, row.release, row.route, row.errorClass, row.message, row.requestId],
    );
  }

  async since(at: string): Promise<ErrorRow[]> {
    const result = await this.pool.query<{
      id: string;
      at: Date;
      release: string;
      route: string;
      error_class: string;
      message: string;
      request_id: string;
    }>(
      `SELECT id, at, release, route, error_class, message, request_id
       FROM errors WHERE at >= $1 ORDER BY at`,
      [at],
    );
    return result.rows.map((row) => ({
      id: row.id,
      at: row.at.toISOString(),
      release: row.release,
      route: row.route,
      errorClass: row.error_class,
      message: row.message,
      requestId: row.request_id,
    }));
  }

  async prune(before: string): Promise<void> {
    await this.pool.query("DELETE FROM errors WHERE at < $1", [before]);
  }
}

export class PostgresMetricsStore implements MetricsStore {
  constructor(private readonly pool: pg.Pool) {}

  async upsert(row: MetricRow): Promise<void> {
    await this.pool.query(
      `INSERT INTO request_metrics (bucket, route, count, error_count, p50, p95, p99)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (bucket, route) DO UPDATE
       SET count = EXCLUDED.count, error_count = EXCLUDED.error_count,
           p50 = EXCLUDED.p50, p95 = EXCLUDED.p95, p99 = EXCLUDED.p99`,
      [row.bucket, row.route, row.count, row.errorCount, row.p50, row.p95, row.p99],
    );
  }

  async since(at: string): Promise<MetricRow[]> {
    const result = await this.pool.query<{
      bucket: Date;
      route: string;
      count: number;
      error_count: number;
      p50: number;
      p95: number;
      p99: number;
    }>(
      `SELECT bucket, route, count, error_count, p50, p95, p99
       FROM request_metrics WHERE bucket >= $1 ORDER BY bucket, route`,
      [at],
    );
    return result.rows.map((row) => ({
      bucket: row.bucket.toISOString(),
      route: row.route,
      count: row.count,
      errorCount: row.error_count,
      p50: row.p50,
      p95: row.p95,
      p99: row.p99,
    }));
  }

  async prune(before: string): Promise<void> {
    await this.pool.query("DELETE FROM request_metrics WHERE bucket < $1", [before]);
  }
}

export async function captureError(
  store: ErrorStore,
  input: {
    error: unknown;
    route: string;
    requestId: string;
    at: string;
    release: string;
  },
): Promise<ErrorRow> {
  const raw = input.error instanceof Error ? input.error.message : "error";
  const row: ErrorRow = {
    id: crypto.randomUUID(),
    at: input.at,
    release: input.release,
    route: input.route,
    errorClass: input.error instanceof Error && input.error.name ? input.error.name : "Error",
    message: scrubMessage(raw),
    requestId: input.requestId,
  };
  await store.insert(row);
  return row;
}
