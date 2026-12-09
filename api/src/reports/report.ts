import { createHash } from "node:crypto";

export type ReportRow = {
  id: string;
  cellPath: string;
  note: string | null;
  valueShown: string;
  createdAt: string;
};

export interface ReportStore {
  insert(row: ReportRow): Promise<void>;
  list(): Promise<ReportRow[]>;
}

const HOUR_MS = 3_600_000;
const LIMIT = 10;
const NOTE_MAX = 500;

export class ReportLimiter {
  private readonly hits = new Map<string, number[]>();

  constructor(
    private readonly limit = LIMIT,
    private readonly windowMs = HOUR_MS,
  ) {}

  allow(clientHash: string, nowMs: number): boolean {
    const start = nowMs - this.windowMs;
    const recent = (this.hits.get(clientHash) ?? []).filter((stamp) => stamp > start);
    if (recent.length >= this.limit) {
      this.hits.set(clientHash, recent);
      return false;
    }
    recent.push(nowMs);
    this.hits.set(clientHash, recent);
    return true;
  }
}

export function clientHash(clientKey: string): string {
  return createHash("sha256").update(clientKey).digest("hex");
}

export function escapeText(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

export async function submitReport(input: {
  body: unknown;
  clientKey: string;
  now: Date;
  store: ReportStore;
  lookup: (cellPath: string) => Promise<string | null>;
  limiter: ReportLimiter;
  id?: string;
}): Promise<{ status: number; report?: ReportRow; error?: string }> {
  const parsed = parseBody(input.body);
  if (!parsed.ok) {
    return { status: 400, error: parsed.error };
  }
  const hash = clientHash(input.clientKey);
  if (!input.limiter.allow(hash, input.now.getTime())) {
    return { status: 429, error: "too many reports" };
  }
  const valueShown = await input.lookup(parsed.cellPath);
  if (valueShown === null) {
    return { status: 400, error: "unknown cell" };
  }
  const report: ReportRow = {
    id: input.id ?? crypto.randomUUID(),
    cellPath: parsed.cellPath,
    note: parsed.note,
    valueShown,
    createdAt: input.now.toISOString(),
  };
  await input.store.insert(report);
  return { status: 201, report };
}

function parseBody(
  body: unknown,
): { ok: true; cellPath: string; note: string | null } | { ok: false; error: string } {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return { ok: false, error: "body must be an object" };
  }
  const record = body as Record<string, unknown>;
  if (typeof record.cellPath !== "string" || !cellPathShape(record.cellPath)) {
    return { ok: false, error: "cellPath is not a board cell" };
  }
  if (record.note === undefined || record.note === null || record.note === "") {
    return { ok: true, cellPath: record.cellPath, note: null };
  }
  if (typeof record.note !== "string") {
    return { ok: false, error: "note must be text" };
  }
  if (record.note.length > NOTE_MAX) {
    return { ok: false, error: "note is too long" };
  }
  return { ok: true, cellPath: record.cellPath, note: record.note };
}

function cellPathShape(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}\/\d+\/(daysRest|pitches3d|pitches7d|battersFaced3d|battersFaced7d)$/.test(
    value,
  );
}

export class MemoryReportStore implements ReportStore {
  readonly rows: ReportRow[] = [];

  async insert(row: ReportRow): Promise<void> {
    this.rows.push(row);
  }

  async list(): Promise<ReportRow[]> {
    return [...this.rows].sort((left, right) => (left.createdAt < right.createdAt ? 1 : -1));
  }
}

const MEMORY = Symbol.for("dugout.reports.memory");
const LIMITER = Symbol.for("dugout.reports.limiter");

type MemorySlot = { store: MemoryReportStore };

export function sharedMemoryReports(): MemoryReportStore {
  const host = globalThis as typeof globalThis & { [MEMORY]?: MemorySlot };
  if (!host[MEMORY]) {
    host[MEMORY] = { store: new MemoryReportStore() };
  }
  return host[MEMORY].store;
}

export function sharedLimiter(): ReportLimiter {
  const host = globalThis as typeof globalThis & { [LIMITER]?: ReportLimiter };
  if (!host[LIMITER]) {
    host[LIMITER] = new ReportLimiter();
  }
  return host[LIMITER];
}
