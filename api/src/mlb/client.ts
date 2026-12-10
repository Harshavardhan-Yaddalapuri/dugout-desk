import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { MIN_REQUEST_INTERVAL_MS } from "../config.js";
import { isRecord } from "../json.js";
import { assertStatsUrl } from "./window.js";

export class TimeoutError extends Error {
  constructor() {
    super("timeout");
    this.name = "TimeoutError";
  }
}

export class MlbGiveUpError extends Error {
  readonly attempts: number;
  readonly url: string;

  constructor(url: string, attempts: number) {
    super(`gave up after ${attempts} attempts for ${url}`);
    this.name = "MlbGiveUpError";
    this.attempts = attempts;
    this.url = url;
  }
}

export class CacheCorruptError extends Error {
  readonly url: string;
  readonly scope: "entry" | "manifest";

  constructor(url: string, scope: "entry" | "manifest" = "entry", detail?: string) {
    super(
      detail ??
        (scope === "manifest"
          ? `cached manifest is unreadable ${url}`
          : `sha256 mismatch for cached response ${url}`),
    );
    this.name = "CacheCorruptError";
    this.url = url;
    this.scope = scope;
  }
}

export interface Clock {
  now(): number;
  sleep(ms: number): Promise<void>;
}

export interface HttpTransport {
  request(input: {
    url: string;
    headers: Record<string, string>;
  }): Promise<{ status: number; body: Uint8Array; contentType?: string }>;
}

export type CachedBody = { status: number; body: Uint8Array; contentType?: string };

export interface CacheStore {
  get(url: string): Promise<CachedBody | null>;
  put(url: string, value: CachedBody, fetchedAt: string): Promise<void>;
}

export type LiveLog = {
  url: string;
  startedAt: string;
  at: string;
  status: number | "error";
  bytes: number;
};

const BACKOFF_MS = [2000, 4000, 8000, 16000] as const;
const MAX_RETRIES = 4;

export class MlbClient {
  private lastLiveAt: number | null = null;
  private turn: Promise<void> = Promise.resolve();

  constructor(
    private readonly deps: {
      transport: HttpTransport;
      cache: CacheStore;
      clock: Clock;
      userAgent: string;
      minIntervalMs?: number;
      onLive?: (entry: LiveLog) => void;
    },
  ) {}

  async get(
    url: string,
    options?: { fresh?: boolean },
  ): Promise<CachedBody & { fromCache: boolean }> {
    assertStatsUrl(url);
    const fresh = options?.fresh === true;
    const run = this.turn.then(async () => {
      if (!fresh) {
        try {
          const cached = await this.deps.cache.get(url);
          if (cached) {
            return { ...cached, fromCache: true as const };
          }
        } catch (error) {
          if (!(error instanceof CacheCorruptError) || error.scope !== "entry") {
            throw error;
          }
        }
      }
      return this.fetchLive(url, !fresh);
    });
    this.turn = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  async peek(url: string): Promise<CachedBody | null> {
    assertStatsUrl(url);
    try {
      return (await this.deps.cache.get(url)) ?? null;
    } catch (error) {
      if (error instanceof CacheCorruptError && error.scope === "entry") {
        return null;
      }
      throw error;
    }
  }

  private async fetchLive(
    url: string,
    store: boolean,
  ): Promise<CachedBody & { fromCache: boolean }> {
    let attempt = 0;
    while (true) {
      const startedAtMs = await this.waitTurn();
      try {
        const response = await this.deps.transport.request({
          url,
          headers: {
            accept: "application/json, text/plain;q=0.9",
            "user-agent": this.deps.userAgent,
          },
        });
        this.log(url, startedAtMs, response.status, response.body.byteLength);
        if (response.status === 408 || response.status === 429 || response.status >= 500) {
          await this.backoffOrGiveUp(url, attempt);
          attempt += 1;
          continue;
        }
        if (store && response.status >= 200 && response.status < 300 && shouldCache(response)) {
          await this.deps.cache.put(url, response, new Date(this.deps.clock.now()).toISOString());
        }
        return { ...response, fromCache: false };
      } catch (error) {
        if (error instanceof MlbGiveUpError) {
          throw error;
        }
        if (!isTimeout(error)) {
          throw error;
        }
        this.log(url, startedAtMs, "error", 0);
        await this.backoffOrGiveUp(url, attempt);
        attempt += 1;
      }
    }
  }

  private async backoffOrGiveUp(url: string, attempt: number): Promise<void> {
    if (attempt >= MAX_RETRIES) {
      throw new MlbGiveUpError(url, attempt + 1);
    }
    const delay = BACKOFF_MS[attempt];
    if (delay === undefined) {
      throw new MlbGiveUpError(url, attempt + 1);
    }
    await this.deps.clock.sleep(delay);
  }

  private async waitTurn(): Promise<number> {
    const minInterval = Math.max(
      this.deps.minIntervalMs ?? MIN_REQUEST_INTERVAL_MS,
      MIN_REQUEST_INTERVAL_MS,
    );
    if (this.lastLiveAt !== null) {
      const elapsed = this.deps.clock.now() - this.lastLiveAt;
      if (elapsed < minInterval) {
        await this.deps.clock.sleep(minInterval - elapsed);
      }
    }
    this.lastLiveAt = this.deps.clock.now();
    return this.lastLiveAt;
  }

  private log(url: string, startedAtMs: number, status: number | "error", bytes: number): void {
    this.deps.onLive?.({
      url,
      startedAt: new Date(startedAtMs).toISOString(),
      at: new Date(this.deps.clock.now()).toISOString(),
      status,
      bytes,
    });
  }
}

export const systemClock: Clock = {
  now: () => Date.now(),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};

type ManifestEntry = {
  url: string;
  fetched_at: string;
  sha256: string;
  bytes: number;
  status: number;
  file: string;
};

type DiskManifest = { entries: ManifestEntry[] };

function isEnoent(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT";
}

export type DiskCacheHooks = {
  writeManifest?: (manifestPath: string, contents: string) => Promise<void>;
};

export class DiskCache implements CacheStore {
  private write: Promise<void> = Promise.resolve();

  constructor(
    private readonly root: string,
    private readonly hooks: DiskCacheHooks = {},
  ) {}

  private exclusive<T>(task: () => Promise<T>): Promise<T> {
    const run = this.write.then(task, task);
    this.write = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  async get(url: string): Promise<CachedBody | null> {
    const manifest = await this.readManifest();
    const entry = manifest.entries.find((row) => row.url === url);
    if (!entry) {
      return null;
    }
    const full = path.join(this.root, entry.file);
    let body: Buffer;
    try {
      body = await readFile(full);
    } catch (error) {
      if (isEnoent(error)) {
        throw new CacheCorruptError(url, "entry", `missing cached body ${full}`);
      }
      throw error;
    }
    const sha256 = createHash("sha256").update(body).digest("hex");
    if (sha256 !== entry.sha256 || body.byteLength !== entry.bytes) {
      throw new CacheCorruptError(url, "entry");
    }
    return { status: entry.status, body: new Uint8Array(body) };
  }

  async put(url: string, value: CachedBody, fetchedAt: string): Promise<void> {
    return this.exclusive(async () => {
      const manifest = await this.readManifest();
      const sha256 = createHash("sha256").update(value.body).digest("hex");
      const file = path.join("bodies", sha256);
      const full = path.join(this.root, file);
      await mkdir(path.dirname(full), { recursive: true });
      const stamp = `${process.pid}.${Date.now()}.${Math.random().toString(16).slice(2)}`;
      const tmp = `${full}.${stamp}.tmp`;
      await writeFile(tmp, value.body);
      await rename(tmp, full);
      const entries = manifest.entries.filter((row) => row.url !== url);
      entries.push({
        url,
        fetched_at: fetchedAt,
        sha256,
        bytes: value.body.byteLength,
        status: value.status,
        file,
      });
      const manifestPath = path.join(this.root, "manifest.json");
      const contents = `${JSON.stringify({ entries }, null, 2)}\n`;
      try {
        await this.commitManifest(manifestPath, contents, stamp);
      } catch (error) {
        await this.sweepUnreferenced();
        throw error;
      }
      await this.sweepUnreferenced();
    });
  }

  private async publishedFiles(): Promise<Set<string> | null> {
    try {
      const manifest = await this.readManifest();
      return new Set(manifest.entries.map((row) => row.file));
    } catch {
      return null;
    }
  }

  private async sweepUnreferenced(): Promise<void> {
    const published = await this.publishedFiles();
    if (published === null) {
      return;
    }
    const dir = path.join(this.root, "bodies");
    let names: string[];
    try {
      names = await readdir(dir);
    } catch (error) {
      if (isEnoent(error)) {
        return;
      }
      throw error;
    }
    const orphans = names.filter(
      (name) => !name.endsWith(".tmp") && !published.has(path.join("bodies", name)),
    );
    const drop = [...names.filter((name) => name.endsWith(".tmp")), ...orphans];
    for (const name of drop) {
      await rm(path.join(dir, name), { force: true });
    }
  }

  private async commitManifest(
    manifestPath: string,
    contents: string,
    stamp: string,
  ): Promise<void> {
    if (this.hooks.writeManifest) {
      await this.hooks.writeManifest(manifestPath, contents);
      return;
    }
    const manifestTmp = `${manifestPath}.${stamp}.tmp`;
    await writeFile(manifestTmp, contents);
    await rename(manifestTmp, manifestPath);
  }

  private async readManifest(): Promise<DiskManifest> {
    try {
      const text = await readFile(path.join(this.root, "manifest.json"), "utf8");
      const parsed: unknown = JSON.parse(text);
      const manifestPath = path.join(this.root, "manifest.json");
      if (!isRecord(parsed) || !Array.isArray(parsed.entries)) {
        throw new CacheCorruptError(manifestPath, "manifest");
      }
      const entries: ManifestEntry[] = [];
      for (const row of parsed.entries) {
        if (!isManifestEntry(row)) {
          throw new CacheCorruptError(manifestPath, "manifest");
        }
        entries.push(row);
      }
      return { entries };
    } catch (error) {
      if (isEnoent(error)) {
        return { entries: [] };
      }
      throw error;
    }
  }
}

function isManifestEntry(value: unknown): value is ManifestEntry {
  if (!isRecord(value)) {
    return false;
  }
  return (
    typeof value.url === "string" &&
    typeof value.fetched_at === "string" &&
    typeof value.sha256 === "string" &&
    typeof value.bytes === "number" &&
    Number.isFinite(value.bytes) &&
    typeof value.status === "number" &&
    Number.isFinite(value.status) &&
    typeof value.file === "string"
  );
}

function shouldCache(value: { body: Uint8Array; contentType?: string }): boolean {
  if (value.body.byteLength === 0) {
    return false;
  }
  const type = (value.contentType ?? "").split(";")[0]?.trim().toLowerCase() ?? "";
  if (type === "text/plain") {
    return true;
  }
  const text = new TextDecoder().decode(value.body);
  const start = text.trimStart();
  const looksLikeJson = start.startsWith("{") || start.startsWith("[") || start.startsWith('"');
  const jsonType = type === "application/json" || type.endsWith("+json");
  if (!jsonType && !looksLikeJson) {
    return true;
  }
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
}

function isTimeout(error: unknown): boolean {
  return error instanceof TimeoutError || (error instanceof Error && error.name === "TimeoutError");
}

export function createFetchTransport(timeoutMs = 20000): HttpTransport {
  return {
    async request(input) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const response = await fetch(input.url, {
          headers: input.headers,
          signal: controller.signal,
        });
        const body = new Uint8Array(await response.arrayBuffer());
        return {
          status: response.status,
          body,
          contentType: response.headers.get("content-type") ?? undefined,
        };
      } catch (error) {
        if (controller.signal.aborted) {
          throw new TimeoutError();
        }
        throw error;
      } finally {
        clearTimeout(timer);
      }
    },
  };
}
