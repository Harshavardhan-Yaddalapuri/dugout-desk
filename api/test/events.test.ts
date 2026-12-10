import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { acceptEvent } from "../src/events/accept.js";
import { EVENT_PROPS, funnel, parseEvent } from "../src/events/parse.js";
import { MemoryEventStore } from "../src/events/store.js";
import { clientHash, clientKey, ReportLimiter } from "../src/reports/report.js";

const clock = { now: () => new Date("2024-06-18T18:00:00.000Z") };

function request(body: unknown, headers: Record<string, string> = {}) {
  const text = JSON.stringify(body);
  return {
    url: "http://127.0.0.1:3000/api/event",
    headers: new Headers({
      "content-type": "application/json",
      host: "127.0.0.1:3000",
      ...headers,
    }),
    body: new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(text));
        controller.close();
      },
    }),
  };
}

class KeySpy extends ReportLimiter {
  readonly keys: string[] = [];

  override allow(key: string, nowMs: number): boolean {
    this.keys.push(key);
    return super.allow(key, nowMs);
  }
}

describe("event rate limit key", () => {
  it("hashes the client address before the limiter sees it", async () => {
    const headers = new Headers({ "x-real-ip": "203.0.113.10" });
    const spy = new KeySpy(100);
    await acceptEvent({
      request: request({ name: "board_viewed", props: {} }, { "x-real-ip": "203.0.113.10" }),
      store: new MemoryEventStore(),
      limiter: spy,
      clock,
    });
    expect(spy.keys).toEqual([clientHash(clientKey(headers))]);
    expect(spy.keys[0]).not.toBe("203.0.113.10");
  });
});

describe("event allowlist", () => {
  it("never keeps a prop key outside the allowlist", () => {
    fc.assert(
      fc.property(
        fc.string(),
        fc.dictionary(fc.string(), fc.oneof(fc.string(), fc.integer(), fc.boolean())),
        (name, props) => {
          const parsed = parseEvent({ name, props });
          if (!parsed.ok) {
            return true;
          }
          return Object.keys(parsed.event.props).every((key) =>
            EVENT_PROPS[parsed.event.name].includes(key),
          );
        },
      ),
    );
  });

  it("rejects an unknown name and stores a golden funnel from the route", async () => {
    const store = new MemoryEventStore();
    const limiter = new ReportLimiter(100);
    const unknown = await acceptEvent({
      request: request({ name: "clicked", props: {} }),
      store,
      limiter,
      clock,
    });
    expect(unknown.status).toBe(400);
    expect(store.rows).toHaveLength(0);
    const ignored = await acceptEvent({
      request: request({ name: "board_viewed", props: {} }, { dnt: "1" }),
      store,
      limiter,
      clock,
    });
    expect(ignored.status).toBe(204);
    expect(store.rows).toHaveLength(0);
    const recorded = [
      ["2024-06-17T12:00:00.000Z", "board_viewed", {}],
      ["2024-06-17T13:00:00.000Z", "board_viewed", {}],
      ["2024-06-18T12:00:00.000Z", "board_viewed", {}],
      ["2024-06-18T13:00:00.000Z", "board_viewed", {}],
      ["2024-06-18T14:00:00.000Z", "board_viewed", {}],
      ["2024-06-18T15:00:00.000Z", "board_viewed", {}],
      ["2024-06-18T12:30:00.000Z", "date_selected", { date: "2024-06-18" }],
      ["2024-06-18T12:40:00.000Z", "date_selected", { date: "2024-06-18" }],
      ["2024-06-18T13:30:00.000Z", "trace_opened", { metric: "pitches3d" }],
      ["2024-06-18T13:40:00.000Z", "trace_opened", { metric: "pitches7d" }],
      ["2024-06-18T14:30:00.000Z", "card_exported", { date: "2024-06-18" }],
      ["2024-06-18T15:30:00.000Z", "wrong_number_reported", { metric: "pitches3d" }],
    ] as const;
    for (const [at, name, props] of recorded) {
      const result = await acceptEvent({
        request: request({ name, props }),
        store,
        limiter,
        clock: { now: () => new Date(at) },
      });
      expect(result.status).toBe(204);
    }
    const view = funnel(store.rows, 2, "2024-06-18");
    expect(view.daily.map((day) => day.counts.board_viewed)).toEqual([2, 4]);
    expect(view.daily[1]?.counts.date_selected).toBe(2);
    expect(view.daily[1]?.counts.trace_opened).toBe(2);
    expect(view.daily[1]?.counts.card_exported).toBe(1);
    expect(view.daily[1]?.counts.wrong_number_reported).toBe(1);
    expect(view.ratios.map((step) => step.ratio)).toEqual([2 / 6, 2 / 2, 1 / 2, 1 / 1]);
    const old = await acceptEvent({
      request: request({ name: "board_viewed", props: {} }),
      store,
      limiter,
      clock: { now: () => new Date("2024-01-01T00:00:00.000Z") },
    });
    expect(old.status).toBe(204);
    await acceptEvent({
      request: request({ name: "board_viewed", props: {} }),
      store,
      limiter,
      clock,
    });
    expect(store.rows.some((row) => row.at.startsWith("2024-01-01"))).toBe(false);
  });
});
