import type pg from "pg";
import { LIST_ROW_CAP } from "../config.js";
import { routeTemplate, sanitizeErrorClass, scrubMessage } from "./text.js";

export type ErrorSource = "server" | "client";

export type ErrorRow = {
  id: string;
  at: string;
  release: string;
  route: string;
  errorClass: string;
  message: string;
  requestId: string;
  source: ErrorSource;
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
  histogram: number[];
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
      `INSERT INTO errors (id, at, release, route, error_class, message, request_id, source)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [
        row.id,
        row.at,
        row.release,
        row.route,
        row.errorClass,
        row.message,
        row.requestId,
        row.source,
      ],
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
      source: ErrorSource;
    }>(
      `SELECT id, at, release, route, error_class, message, request_id, source
       FROM errors WHERE at >= $1 ORDER BY at
       LIMIT ${LIST_ROW_CAP}`,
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
      source: row.source === "client" ? "client" : "server",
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
      `INSERT INTO request_metrics (bucket, route, count, error_count, p50, p95, p99, histogram)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb)
       ON CONFLICT (bucket, route) DO UPDATE
       SET count = EXCLUDED.count, error_count = EXCLUDED.error_count,
           p50 = EXCLUDED.p50, p95 = EXCLUDED.p95, p99 = EXCLUDED.p99,
           histogram = EXCLUDED.histogram`,
      [
        row.bucket,
        row.route,
        row.count,
        row.errorCount,
        row.p50,
        row.p95,
        row.p99,
        JSON.stringify(row.histogram),
      ],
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
      histogram: unknown;
    }>(
      `SELECT bucket, route, count, error_count, p50, p95, p99, histogram
       FROM request_metrics WHERE bucket >= $1 ORDER BY bucket, route
       LIMIT ${LIST_ROW_CAP}`,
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
      histogram: readHistogram(row.histogram),
    }));
  }

  async prune(before: string): Promise<void> {
    await this.pool.query("DELETE FROM request_metrics WHERE bucket < $1", [before]);
  }
}

function readHistogram(value: unknown): number[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.map((item) => (typeof item === "number" ? item : Number(item)));
}

function pgCode(error: unknown): string | null {
  if (typeof error !== "object" || error === null || !("code" in error)) {
    return null;
  }
  const code = (error as { code: unknown }).code;
  if (typeof code !== "string" || !/^[0-9A-Z]{5}$/.test(code)) {
    return null;
  }
  return code;
}

export async function captureError(
  store: ErrorStore,
  input: {
    error: unknown;
    route: string;
    requestId: string;
    at: string;
    release: string;
    source?: ErrorSource;
  },
): Promise<ErrorRow> {
  const code = pgCode(input.error);
  const raw = input.error instanceof Error ? input.error.message : "error";
  const named = input.error instanceof Error && input.error.name ? input.error.name : "Error";
  const row: ErrorRow = {
    id: crypto.randomUUID(),
    at: input.at,
    release: input.release,
    route: routeTemplate(input.route),
    errorClass: sanitizeErrorClass(code ? `pg_${code}` : named),
    message: code ? "" : scrubMessage(raw),
    requestId: input.requestId,
    source: input.source ?? "server",
  };
  await store.insert(row);
  return row;
}
