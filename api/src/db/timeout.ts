import { requestContext } from "../observe/context.js";

export function isStatementTimeout(error: unknown, depth = 0): boolean {
  if (depth > 5 || typeof error !== "object" || error === null) {
    return false;
  }
  if ("code" in error && (error as { code?: unknown }).code === "57014") {
    return true;
  }
  if ("cause" in error && isStatementTimeout((error as { cause?: unknown }).cause, depth + 1)) {
    return true;
  }
  if (
    "originalError" in error &&
    isStatementTimeout((error as { originalError?: unknown }).originalError, depth + 1)
  ) {
    return true;
  }
  return false;
}

const TIMEOUTS = Symbol.for("dugout.statement-timeout");

function timedOut(): Set<string> {
  const host = globalThis as typeof globalThis & { [TIMEOUTS]?: Set<string> };
  if (!host[TIMEOUTS]) {
    host[TIMEOUTS] = new Set();
  }
  return host[TIMEOUTS];
}

export function markStatementTimeout(requestId: string): void {
  if (requestId.length > 0) {
    timedOut().add(requestId);
  }
}

export function statementTimeoutMarked(requestId: string): boolean {
  return timedOut().has(requestId);
}

export function clearStatementTimeout(requestId: string): void {
  timedOut().delete(requestId);
}

export function noteStatementTimeout(): void {
  const requestId = requestContext.getStore()?.requestId;
  if (requestId) {
    markStatementTimeout(requestId);
  }
}

export function isTimeoutFailure(error: unknown): boolean {
  if (isStatementTimeout(error)) {
    return true;
  }
  if (typeof error === "object" && error !== null && "extensions" in error) {
    const code = (error as { extensions?: { code?: unknown } }).extensions?.code;
    return code === "STATEMENT_TIMEOUT";
  }
  return false;
}

export function statementTimeoutResponse(requestId: string): {
  status: 503;
  body: { error: "statement timeout"; requestId: string };
} {
  return { status: 503, body: { error: "statement timeout", requestId } };
}
