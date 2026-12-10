import http from "node:http";
import { PostgresAlertSink } from "../alerts/sink.js";
import { systemClock } from "../clock.js";
import { sharedPool } from "../db/pool.js";
import { statementTimeoutResponse } from "../db/timeout.js";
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

export function hookRequests(): void {
  if (hooked) {
    return;
  }
  hooked = true;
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
    const originalWriteHead = res.writeHead;
    const originalEnd = res.end;
    res.writeHead = ((status: number, ...args: unknown[]) => {
      if (requestContext.getStore()?.statementTimeout) {
        return originalWriteHead.call(res, 503, {
          "content-type": "application/json; charset=utf-8",
          "x-request-id": requestId,
        });
      }
      return originalWriteHead.apply(res, [status, ...args] as never);
    }) as typeof res.writeHead;
    res.end = ((chunk?: unknown, ...args: unknown[]) => {
      if (requestContext.getStore()?.statementTimeout) {
        const payload = statementTimeoutResponse(requestId);
        if (!res.headersSent) {
          res.statusCode = payload.status;
          res.setHeader("content-type", "application/json; charset=utf-8");
          res.setHeader("x-request-id", requestId);
        }
        return originalEnd.apply(res, [JSON.stringify(payload.body)] as never);
      }
      return originalEnd.apply(res, [chunk, ...args] as never);
    }) as typeof res.end;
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
