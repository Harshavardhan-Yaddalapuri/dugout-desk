import { createHash, timingSafeEqual } from "node:crypto";
import { platformClientKey } from "../http/client-key.js";
import { redactAddresses } from "../observe/text.js";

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
const GLOBAL_LIMIT = 100;
const BODY_MAX = 4096;
const NOTE_MAX = 500;

export class ReportLimiter {
  private readonly hits = new Map<string, number[]>();
  private globalHits: number[] = [];

  constructor(
    private readonly limit = LIMIT,
    private readonly windowMs = HOUR_MS,
    private readonly globalLimit = GLOBAL_LIMIT,
  ) {}

  allow(clientHash: string, nowMs: number): boolean {
    const start = nowMs - this.windowMs;
    const recent = (this.hits.get(clientHash) ?? []).filter((stamp) => stamp > start);
    this.globalHits = this.globalHits.filter((stamp) => stamp > start);
    if (recent.length >= this.limit || this.globalHits.length >= this.globalLimit) {
      this.hits.set(clientHash, recent);
      return false;
    }
    recent.push(nowMs);
    this.globalHits.push(nowMs);
    this.hits.set(clientHash, recent);
    return true;
  }
}

export function clientKey(
  headers: Headers,
  env: NodeJS.ProcessEnv = process.env,
  socketAddress?: string | null,
): string {
  return platformClientKey(headers, env, socketAddress);
}

export function tokenMatches(expected: string | undefined, presented: string | null): boolean {
  if (!expected || presented === null) {
    return false;
  }
  const left = Buffer.from(expected);
  const right = Buffer.from(presented);
  if (left.length !== right.length) {
    return false;
  }
  return timingSafeEqual(left, right);
}

export type ReportBodyResult =
  | { ok: true; body: unknown }
  | { ok: false; status: number; error: string };

export function originAllowed(
  origin: string,
  request: { url: string; headers: Headers },
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  const configured = env.SITE_ORIGIN?.trim();
  if (configured) {
    return origin === configured;
  }
  let host = request.headers.get("host")?.trim() ?? "";
  if (!host) {
    try {
      host = new URL(request.url).host;
    } catch {
      return false;
    }
  }
  let parsed: URL;
  try {
    parsed = new URL(origin);
  } catch {
    return false;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return false;
  }
  return parsed.host === host;
}

function isJsonContentType(value: string): boolean {
  const media = value.split(";")[0]?.trim().toLowerCase() ?? "";
  return media === "application/json";
}

export async function readReportBody(request: {
  url: string;
  headers: Headers;
  body: ReadableStream<Uint8Array> | null;
}): Promise<ReportBodyResult> {
  const contentType = request.headers.get("content-type") ?? "";
  if (!isJsonContentType(contentType)) {
    return { ok: false, status: 415, error: "content type" };
  }
  const origin = request.headers.get("origin");
  if (origin && !originAllowed(origin, request)) {
    return { ok: false, status: 403, error: "origin" };
  }
  const declared = request.headers.get("content-length");
  if (declared !== null && Number(declared) > BODY_MAX) {
    return { ok: false, status: 413, error: "too large" };
  }
  if (!request.body) {
    return { ok: false, status: 400, error: "body must be an object" };
  }
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const step = await reader.read();
    if (step.done) {
      break;
    }
    total += step.value.byteLength;
    if (total > BODY_MAX) {
      await reader.cancel();
      return { ok: false, status: 413, error: "too large" };
    }
    chunks.push(step.value);
  }
  if (declared !== null && total !== Number(declared)) {
    return { ok: false, status: 400, error: "content length" };
  }
  const text = new TextDecoder().decode(Buffer.concat(chunks));
  try {
    return { ok: true, body: JSON.parse(text) as unknown };
  } catch {
    return { ok: false, status: 400, error: "body must be an object" };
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
  const valueShown = await input.lookup(parsed.cellPath);
  if (valueShown === null) {
    return { status: 400, error: "unknown cell" };
  }
  const hash = clientHash(input.clientKey);
  if (!input.limiter.allow(hash, input.now.getTime())) {
    return { status: 429, error: "too many reports" };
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
  return { ok: true, cellPath: record.cellPath, note: redactAddresses(record.note) };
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
    const widened = process.env.DUGOUT_TEST_ROUTES === "1";
    host[LIMITER] = new ReportLimiter(
      widened ? 10_000 : LIMIT,
      HOUR_MS,
      widened ? 100_000 : GLOBAL_LIMIT,
    );
  }
  return host[LIMITER];
}
