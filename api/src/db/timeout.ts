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

export function noteStatementTimeout(): void {
  const store = requestContext.getStore();
  if (store) {
    store.statementTimeout = true;
  }
}

export function statementTimeoutResponse(requestId: string): {
  status: 503;
  body: { error: "statement timeout"; requestId: string };
} {
  return { status: 503, body: { error: "statement timeout", requestId } };
}
