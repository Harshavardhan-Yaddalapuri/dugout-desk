import { describe, expect, it } from "vitest";
import { resetVisitors, visitorAllowed, visitorKey } from "../lib/rate";

describe("visitor rate limit", () => {
  it("returns false once the visitor is over the cap", () => {
    resetVisitors();
    expect(visitorAllowed("203.0.113.5", 1_000, 2, 60_000)).toBe(true);
    expect(visitorAllowed("203.0.113.5", 1_001, 2, 60_000)).toBe(true);
    expect(visitorAllowed("203.0.113.5", 1_002, 2, 60_000)).toBe(false);
    expect(visitorAllowed("203.0.113.9", 1_002, 2, 60_000)).toBe(true);
  });

  it("uses the platform headers on Vercel and the socket address elsewhere", () => {
    const spoofed = new Headers({
      "x-real-ip": "203.0.113.5",
      "x-forwarded-for": "198.51.100.8",
      "x-vercel-forwarded-for": "203.0.113.9, 10.0.0.1",
    });
    const vercel = { VERCEL: "1", NODE_ENV: "test" } as NodeJS.ProcessEnv;
    const local = { NODE_ENV: "test" } as NodeJS.ProcessEnv;
    expect(visitorKey(spoofed, vercel, "127.0.0.1")).toBe("203.0.113.9");
    const forwardedOnly = new Headers({
      "x-real-ip": "203.0.113.5",
      "x-forwarded-for": "198.51.100.8",
    });
    expect(visitorKey(forwardedOnly, vercel, "127.0.0.1")).toBe("198.51.100.8");
    expect(visitorKey(spoofed, local, "192.0.2.10")).toBe("192.0.2.10");
    expect(visitorKey(spoofed, local, null)).toBe("anon");
  });
});
