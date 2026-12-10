import type { Clock } from "../clock.js";
import { systemClock } from "../clock.js";
import { clientHash, clientKey, type ReportLimiter, readReportBody } from "../reports/report.js";
import { parseEvent } from "./parse.js";
import type { EventStore } from "./store.js";

export async function acceptEvent(input: {
  request: { url: string; headers: Headers; body: ReadableStream<Uint8Array> | null };
  store: EventStore;
  limiter: ReportLimiter;
  clock?: Clock;
}): Promise<{ status: number; error?: string }> {
  const dnt = input.request.headers.get("dnt");
  const gpc = input.request.headers.get("sec-gpc");
  if (dnt === "1" || gpc === "1") {
    return { status: 204 };
  }
  const read = await readReportBody(input.request);
  if (!read.ok) {
    return { status: read.status, error: read.error };
  }
  const parsed = parseEvent(read.body);
  if (!parsed.ok) {
    return { status: 400, error: parsed.error };
  }
  if (
    !input.limiter.allow(
      clientHash(clientKey(input.request.headers)),
      (input.clock ?? systemClock).now().getTime(),
    )
  ) {
    return { status: 429, error: "too many reports" };
  }
  const at = (input.clock ?? systemClock).now().toISOString();
  await input.store.insert({
    id: crypto.randomUUID(),
    name: parsed.event.name,
    at,
    props: parsed.event.props,
  });
  return { status: 204 };
}
