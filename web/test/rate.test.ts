import { describe, expect, it } from "vitest";
import { resetVisitors, visitorAllowed, visitorKey } from "../lib/rate";

describe("visitor rate limit", () => {
  it("returns false once the visitor is over the cap", () => {
    resetVisitors();
    const headers = new Headers({ "x-real-ip": "203.0.113.5" });
    expect(visitorKey(headers)).toBe("203.0.113.5");
    expect(visitorAllowed("203.0.113.5", 1_000, 2, 60_000)).toBe(true);
    expect(visitorAllowed("203.0.113.5", 1_001, 2, 60_000)).toBe(true);
    expect(visitorAllowed("203.0.113.5", 1_002, 2, 60_000)).toBe(false);
    expect(visitorAllowed("203.0.113.9", 1_002, 2, 60_000)).toBe(true);
  });
});
