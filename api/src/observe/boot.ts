import http from "node:http";
import { PostgresAlertSink } from "../alerts/sink.js";
import { systemClock } from "../clock.js";
import { sharedPool } from "../db/pool.js";
import {
  clearStatementTimeout,
  statementTimeoutMarked,
  statementTimeoutResponse,
} from "../db/timeout.js";
import { PostgresIngestRunStore } from "../refresh/store.js";
import { logRequest, requestContext } from "./context.js";
import { flushMetrics, recordSample } from "./histogram.js";
import { openErrorStore, openMetricsStore } from "./open.js";
import { acceptRequestId, routeTemplate } from "./text.js";
import { evaluateOps } from "./tick.js";

const TICK = Symbol.for("dugout.ops.ticker");
let hooked = false;
let tickBusy = false;

export function resetTickGate(): void {
  tickBusy = false;
}

export function scheduleTick(run: () => Promise<void>): void {
  if (tickBusy) {
    return;
  }
  tickBusy = true;
  void run().finally(() => {
    tickBusy = false;
  });
}

function requestIdOf(res: http.ServerResponse): string | null {
  const header = res.req?.headers["x-request-id"];
  const inbound = Array.isArray(header) ? header[0] : header;
  if (!inbound) {
    return null;
  }
  return acceptRequestId(inbound);
}

function timeoutHeaders(requestId: string): Record<string, string> {
  return {
    "content-type": "application/json; charset=utf-8",
    "x-request-id": requestId,
  };
}

function clearEncodedBody(res: http.ServerResponse): void {
  res.removeHeader("content-encoding");
  res.removeHeader("content-length");
  res.removeHeader("transfer-encoding");
}

function installTimeoutResponse(): void {
  const proto = http.ServerResponse.prototype;
  const originalWriteHead = proto.writeHead;
  const originalWrite = proto.write;
  const originalEnd = proto.end;
  proto.writeHead = function writeHead(
    this: http.ServerResponse,
    status: number,
    ...args: unknown[]
  ) {
    const requestId = requestIdOf(this);
    if (requestId && statementTimeoutMarked(requestId)) {
      clearEncodedBody(this);
      return originalWriteHead.call(this, 503, timeoutHeaders(requestId));
    }
    return originalWriteHead.apply(this, [status, ...args] as never);
  } as typeof proto.writeHead;
  proto.write = function write(this: http.ServerResponse, chunk?: unknown, ...args: unknown[]) {
    const requestId = requestIdOf(this);
    if (requestId && statementTimeoutMarked(requestId)) {
      return true;
    }
    return originalWrite.apply(this, [chunk, ...args] as never);
  } as typeof proto.write;
  proto.end = function end(this: http.ServerResponse, chunk?: unknown, ...args: unknown[]) {
    const requestId = requestIdOf(this);
    if (requestId && statementTimeoutMarked(requestId)) {
      clearStatementTimeout(requestId);
      const payload = statementTimeoutResponse(requestId);
      if (!this.headersSent) {
        clearEncodedBody(this);
        originalWriteHead.call(this, payload.status, timeoutHeaders(requestId));
      }
      return originalEnd.apply(this, [JSON.stringify(payload.body)] as never);
    }
    return originalEnd.apply(this, [chunk, ...args] as never);
  } as typeof proto.end;
}

export function hookRequests(): void {
  if (hooked) {
    return;
  }
  hooked = true;
  installTimeoutResponse();
  const server = http.Server.prototype as unknown as {
    emit: (event: string, ...args: unknown[]) => boolean;
  };
  const original = server.emit;
  server.emit = function (this: http.Server, event: string, ...args: unknown[]) {
    if (event !== "request") {
      return original.call(this, event, ...args);
    }
    const req = args[0] as http.IncomingMessage | undefined;
    const res = args[1] as http.ServerResponse | undefined;
    if (!req || !res) {
      return original.call(this, event, ...args);
    }
    const started = Date.now();
    const header = req.headers["x-request-id"];
    const inbound = Array.isArray(header) ? header[0] : header;
    const requestId = acceptRequestId(inbound ?? null);
    if (process.env.VERCEL !== "1") {
      const address = req.socket?.remoteAddress?.trim();
      if (address) {
        req.headers["x-dugout-socket"] = address;
      } else {
        delete req.headers["x-dugout-socket"];
      }
    }
    res.on("finish", () => {
      const path = (req.url ?? "/").split("?")[0] || "/";
      if (path.startsWith("/_next") || path === "/favicon.ico") {
        return;
      }
      const status = res.statusCode ?? 0;
      const route = routeTemplate(path);
      const ms = Date.now() - started;
      recordSample({ route, ms, error: status >= 500, at: started });
      const sent = res.getHeader("x-request-id");
      logRequest({
        msg: "request",
        requestId: typeof sent === "string" && sent.length > 0 ? sent : requestId,
        route,
        ms,
        status,
      });
    });
    return requestContext.run({ requestId }, () => original.call(this, event, ...args));
  };
}

export function startOpsTicker(intervalMs: number): void {
  const host = globalThis as typeof globalThis & { [TICK]?: boolean };
  if (host[TICK]) {
    return;
  }
  if (process.env.NODE_ENV === "test" && process.env.DUGOUT_OPS_TICK !== "1") {
    return;
  }
  host[TICK] = true;
  const timer = setInterval(() => {
    scheduleTick(() => tickOps().catch(() => undefined));
  }, intervalMs);
  timer.unref();
}

export function bootOps(): void {
  hookRequests();
  const raw = Number(process.env.DUGOUT_OPS_INTERVAL_MS ?? "30000");
  startOpsTicker(Number.isFinite(raw) && raw >= 100 ? raw : 30_000);
}

async function tickOps(): Promise<void> {
  if (process.env.DATA_MODE === "postgres" && process.env.DATABASE_URL) {
    const pool = sharedPool(process.env.DATABASE_URL);
    await evaluateOps({
      clock: systemClock,
      errors: openErrorStore(),
      metrics: openMetricsStore(),
      runs: new PostgresIngestRunStore(pool),
      alerts: new PostgresAlertSink(pool),
    });
    return;
  }
  await flushMetrics(openMetricsStore(), systemClock);
}
