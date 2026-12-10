import type { ServerResponse } from "node:http";
import { createRequire } from "node:module";
import { requestContext } from "../observe/context.js";

const require = createRequire(import.meta.url);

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

const MARK = Symbol.for("dugout.statement-timeout");
const RESP = Symbol.for("dugout.response");

type Marked = ServerResponse & { [MARK]?: true };
type Stamped = { [RESP]?: ServerResponse };

type NextWorkUnit = {
  workUnitAsyncStorageInstance: {
    getStore: () => Stamped | undefined;
    run: (this: unknown, ...args: unknown[]) => unknown;
  };
};

const nextWorkUnit = loadNextWorkUnit();

function loadNextWorkUnit(): NextWorkUnit | null {
  try {
    return require("next/dist/server/app-render/work-unit-async-storage-instance.js") as NextWorkUnit;
  } catch {
    return null;
  }
}

function responseInScope(): ServerResponse | undefined {
  const bound = requestContext.getStore()?.response;
  if (bound) {
    return bound;
  }
  return nextWorkUnit?.workUnitAsyncStorageInstance.getStore()?.[RESP];
}

export function currentResponse(): ServerResponse | undefined {
  return responseInScope();
}

export function markResponse(res: ServerResponse | undefined): void {
  if (res) {
    (res as Marked)[MARK] = true;
  }
}

export function noteStatementTimeout(): void {
  markResponse(responseInScope());
}

export function responseTimedOut(res: ServerResponse): boolean {
  return (res as Marked)[MARK] === true;
}

export function installNextResponseStamp(): void {
  const instance = nextWorkUnit?.workUnitAsyncStorageInstance;
  if (!instance || instance.run.name === "stampResponse") {
    return;
  }
  const original = instance.run;
  instance.run = function stampResponse(this: unknown, ...args: unknown[]) {
    const store = args[0];
    const response = requestContext.getStore()?.response;
    if (response && store && typeof store === "object") {
      (store as Stamped)[RESP] = response;
    }
    return original.apply(this, args);
  };
}

export function statementTimeoutResponse(requestId: string): {
  status: 503;
  body: { error: "statement timeout"; requestId: string };
} {
  return { status: 503, body: { error: "statement timeout", requestId } };
}
