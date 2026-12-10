import { AsyncLocalStorage } from "node:async_hooks";
import type { ServerResponse } from "node:http";

export type RequestContext = {
  requestId: string;
  response?: ServerResponse;
};

export const requestContext = new AsyncLocalStorage<RequestContext>();

export function prefixSql(text: string): string {
  const requestId = requestContext.getStore()?.requestId;
  if (!requestId || text.startsWith("/* rid=")) {
    return text;
  }
  return `/* rid=${requestId} */ ${text}`;
}

export function logRequest(input: {
  level?: "info" | "error";
  msg: string;
  requestId: string;
  route: string;
  ms: number;
  status: number;
  at?: string;
}): void {
  console.log(
    JSON.stringify({
      ts: input.at ?? new Date().toISOString(),
      level: input.level ?? "info",
      msg: input.msg,
      request_id: input.requestId,
      route: input.route,
      ms: input.ms,
      status: input.status,
    }),
  );
}
