import { timingSafeEqual } from "node:crypto";
import { describe, expect, it } from "vitest";
import { CLUB_TEAM_ID, SEASON_MAX, SEASON_MIN } from "../src/config.js";
import {
  clientKey,
  MemoryReportStore,
  ReportLimiter,
  readReportBody,
  submitReport,
  tokenMatches,
} from "../src/reports/report.js";
import { DeskMemoryRepository } from "../src/repository/desk-memory.js";
import { RULE_IDS, reasonText } from "../src/rules/availability.js";
import type { BoardPitcher } from "../src/rules/board.js";
import { defaultRules } from "../src/rules/defaults.js";
import { howText } from "../src/rules/how.js";
import {
  rollup,
  rulesHash,
  scorecardHeadline,
  scorePitcherGame,
  scoreRange,
} from "../src/scorecard/score.js";
import { buildDeskCard } from "../src/seed/desk.js";

const cell = "2024-06-18/2/pitches3d";
const now = new Date("2024-06-18T18:00:00.000Z");

function headers(init: Record<string, string>): Headers {
  return new Headers(init);
}

function jsonBody(text: string): ReadableStream<Uint8Array> {
  return new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode(text));
      controller.close();
    },
  });
}

describe("M1 client key", () => {
  it("ignores spoofed x-forwarded-for and shares one anon bucket", () => {
    const first = clientKey(headers({ "x-forwarded-for": "1.1.1.1" }));
    const second = clientKey(headers({ "x-forwarded-for": "2.2.2.2" }));
    expect(first).toBe("anon");
    expect(second).toBe("anon");
    expect(first).toBe(second);
  });

  it("uses the platform headers on Vercel and ignores spoofed headers off Vercel", () => {
    const vercel = { VERCEL: "1", NODE_ENV: "test" } as NodeJS.ProcessEnv;
    expect(
      clientKey(
        headers({
          "x-vercel-forwarded-for": "9.9.9.9, 8.8.8.8",
          "x-real-ip": "7.7.7.7",
          "x-forwarded-for": "1.1.1.1",
        }),
        vercel,
      ),
    ).toBe("9.9.9.9");
    expect(
      clientKey(headers({ "x-forwarded-for": "1.1.1.1", "x-real-ip": "7.7.7.7" }), vercel),
    ).toBe("1.1.1.1");
    expect(clientKey(headers({ "x-real-ip": "7.7.7.7", "x-forwarded-for": "1.1.1.1" }))).toBe(
      "anon",
    );
  });

  it("returns 429 on the 11th report from the same platform IP", async () => {
    const limiter = new ReportLimiter();
    const store = new MemoryReportStore();
    const key = clientKey(headers({ "x-vercel-forwarded-for": "9.9.9.9" }));
    for (let index = 0; index < 10; index += 1) {
      const saved = await submitReport({
        body: { cellPath: cell },
        clientKey: key,
        now,
        store,
        lookup: async () => "10",
        limiter,
      });
      expect(saved.status).toBe(201);
    }
    const blocked = await submitReport({
      body: { cellPath: cell },
      clientKey: key,
      now,
      store,
      lookup: async () => "10",
      limiter,
    });
    expect(blocked.status).toBe(429);
  });

  it("returns 429 on the 101st stored report in the hour", async () => {
    const limiter = new ReportLimiter();
    const store = new MemoryReportStore();
    for (let client = 0; client < 10; client += 1) {
      for (let index = 0; index < 10; index += 1) {
        const saved = await submitReport({
          body: { cellPath: cell },
          clientKey: `10.0.0.${client}`,
          now,
          store,
          lookup: async () => "10",
          limiter,
        });
        expect(saved.status).toBe(201);
      }
    }
    const blocked = await submitReport({
      body: { cellPath: cell },
      clientKey: "10.0.0.99",
      now,
      store,
      lookup: async () => "10",
      limiter,
    });
    expect(blocked.status).toBe(429);
    expect(store.rows).toHaveLength(100);
  });
});

describe("M2 body cap", () => {
  it("rejects a declared content-length over 4096 before reading", async () => {
    let read = false;
    const body = {
      getReader() {
        read = true;
        throw new Error("body was read");
      },
    } as unknown as ReadableStream<Uint8Array>;
    const result = await readReportBody({
      url: "http://127.0.0.1:3000/api/report",
      headers: new Headers({
        "content-type": "application/json",
        "content-length": "20000000",
      }),
      body,
    });
    expect(result).toEqual({ ok: false, status: 413, error: "too large" });
    expect(read).toBe(false);
  });

  it("rejects a stream that exceeds 4096 when content-length is missing or short", async () => {
    const chunk = new TextEncoder().encode("x".repeat(5000));
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(chunk);
        controller.close();
      },
    });
    const result = await readReportBody({
      url: "http://127.0.0.1:3000/api/report",
      headers: new Headers({ "content-type": "application/json", "content-length": "10" }),
      body,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.status).toBe(413);
    }
  });

  it("returns a json 400 when content-length does not match a small body", async () => {
    const text = JSON.stringify({ cellPath: cell });
    const result = await readReportBody({
      url: "http://127.0.0.1:3000/api/report",
      headers: new Headers({ "content-type": "application/json", "content-length": "2" }),
      body: new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode(text));
          controller.close();
        },
      }),
    });
    expect(result).toEqual({ ok: false, status: 400, error: "content length" });
  });

  it("accepts a 4096-byte json body", async () => {
    const payload = JSON.stringify({ cellPath: cell });
    const text = payload + " ".repeat(4096 - Buffer.byteLength(payload));
    expect(Buffer.byteLength(text)).toBe(4096);
    const result = await readReportBody({
      url: "http://127.0.0.1:3000/api/report",
      headers: new Headers({
        "content-type": "application/json",
        "content-length": "4096",
      }),
      body: new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode(text));
          controller.close();
        },
      }),
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.body).toEqual({ cellPath: cell });
    }
  });
});

describe("m2 content type and origin", () => {
  it("rejects text/plain with 415 and a foreign origin with 403", async () => {
    const plain = await readReportBody({
      url: "http://127.0.0.1:3000/api/report",
      headers: new Headers({ "content-type": "text/plain" }),
      body: new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode("{}"));
          controller.close();
        },
      }),
    });
    expect(plain.ok).toBe(false);
    if (!plain.ok) {
      expect(plain.status).toBe(415);
    }
    const foreign = await readReportBody({
      url: "http://127.0.0.1:3000/api/report",
      headers: new Headers({
        "content-type": "application/json",
        origin: "https://evil.example",
      }),
      body: new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode("{}"));
          controller.close();
        },
      }),
    });
    expect(foreign.ok).toBe(false);
    if (!foreign.ok) {
      expect(foreign.status).toBe(403);
    }
    const sameHost = await readReportBody({
      url: "http://localhost:3000/api/report",
      headers: new Headers({
        "content-type": "application/json",
        origin: "http://127.0.0.1:3000",
        host: "127.0.0.1:3000",
        "x-forwarded-host": "127.0.0.1:3000",
        "x-forwarded-proto": "http",
      }),
      body: new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode("{}"));
          controller.close();
        },
      }),
    });
    expect(sameHost.ok).toBe(true);
  });

  it("rejects a forwarded-host origin spoof and accepts the host origin", async () => {
    const previous = process.env.SITE_ORIGIN;
    delete process.env.SITE_ORIGIN;
    const body = JSON.stringify({ cellPath: cell });
    const attack = await readReportBody({
      url: "http://127.0.0.1:3000/api/report",
      headers: headers({
        "content-type": "application/json",
        origin: "https://evil.example",
        host: "127.0.0.1:3000",
        "x-forwarded-host": "evil.example",
        "x-forwarded-proto": "https",
      }),
      body: jsonBody(body),
    });
    expect(attack).toEqual({ ok: false, status: 403, error: "origin" });
    const legitimate = await readReportBody({
      url: "http://127.0.0.1:3000/api/report",
      headers: headers({
        "content-type": "application/json",
        origin: "http://127.0.0.1:3000",
        host: "127.0.0.1:3000",
        "x-forwarded-host": "evil.example",
        "x-forwarded-proto": "https",
      }),
      body: jsonBody(body),
    });
    expect(legitimate.ok).toBe(true);
    if (!legitimate.ok) {
      return;
    }
    const stored = await submitReport({
      body: legitimate.body,
      clientKey: "anon",
      now,
      store: new MemoryReportStore(),
      lookup: async () => "10",
      limiter: new ReportLimiter(),
    });
    expect(stored.status).toBe(201);
    if (previous === undefined) {
      delete process.env.SITE_ORIGIN;
    } else {
      process.env.SITE_ORIGIN = previous;
    }
  });
});

describe("m1 admin token", () => {
  it("accepts only an equal token and uses a length-checked compare", () => {
    expect(tokenMatches(undefined, "secret")).toBe(false);
    expect(tokenMatches("secret", null)).toBe(false);
    expect(tokenMatches("secret", "")).toBe(false);
    expect(tokenMatches("secret", "secre")).toBe(false);
    expect(tokenMatches("secret", "wrong!")).toBe(false);
    expect(tokenMatches("secret", "secret")).toBe(true);
    expect(tokenMatches.toString()).toContain("timingSafeEqual");
    expect(typeof timingSafeEqual).toBe("function");
  });
});

describe("m3 cap counts only stored reports", () => {
  it("allows a good report after 10 unknown paths", async () => {
    const limiter = new ReportLimiter();
    const store = new MemoryReportStore();
    for (let index = 0; index < 10; index += 1) {
      const bad = await submitReport({
        body: { cellPath: "2024-06-18/999/pitches3d" },
        clientKey: "anon",
        now,
        store,
        lookup: async () => null,
        limiter,
      });
      expect(bad.status).toBe(400);
    }
    const good = await submitReport({
      body: { cellPath: cell },
      clientKey: "anon",
      now,
      store,
      lookup: async () => "10",
      limiter,
    });
    expect(good.status).toBe(201);
  });
});

describe("M3 strict same-day scoring", () => {
  it("does not judge a same-day appearance whose start is missing or equal", () => {
    const pitcher: BoardPitcher = {
      personId: 104,
      name: "Open",
      onActiveRoster: true,
      seasonAppearances: 2,
      appearances: [
        {
          id: 1,
          gamePk: 4990,
          date: "2024-05-01",
          pitches: 12,
          battersFaced: 4,
          isStarter: false,
          startTimeUtc: null,
        },
        {
          id: 2,
          gamePk: 4991,
          date: "2024-05-01",
          pitches: 12,
          battersFaced: 4,
          isStarter: false,
          startTimeUtc: "2024-05-01T17:00:00.000Z",
        },
      ],
    };
    const entry = scorePitcherGame({
      pitcher,
      game: {
        gamePk: 5001,
        date: "2024-05-01",
        startTimeUtc: "2024-05-01T17:00:00.000Z",
      },
      appeared: { pitches: 8 },
      rules: defaultRules,
    });
    expect(entry.verdict).toBe("Available");
    expect(entry.outcome).toBe("unjudged");
  });

  it("still marks the later doubleheader leg Down when game 1 started earlier", () => {
    const pitcher: BoardPitcher = {
      personId: 106,
      name: "Twin",
      onActiveRoster: true,
      seasonAppearances: 1,
      appearances: [
        {
          id: 5106,
          gamePk: 5101,
          date: "2024-05-02",
          pitches: 15,
          battersFaced: 5,
          isStarter: false,
          startTimeUtc: "2024-05-02T17:00:00.000Z",
        },
      ],
    };
    const entry = scorePitcherGame({
      pitcher,
      game: {
        gamePk: 5102,
        date: "2024-05-02",
        startTimeUtc: "2024-05-02T23:00:00.000Z",
      },
      appeared: null,
      rules: defaultRules,
    });
    expect(entry.verdict).toBe("Down");
    expect(entry.drivingRule).toBe("pitched-earlier-today");
    expect(entry.outcome).toBe("hit");
  });
});

describe("m4 how page reasons", () => {
  it("includes every reason the engine can emit", () => {
    const text = howText(defaultRules);
    for (const id of Object.values(RULE_IDS)) {
      expect(text).toContain(reasonText(id, defaultRules));
    }
    expect(text).toContain("known sum");
  });
});

describe("m5 padding games", () => {
  it("keeps confidence-padding games out of the scorecard", async () => {
    const card = buildDeskCard();
    const padding = card.games.filter((game) => game.confidencePadding);
    expect(padding.length).toBeGreaterThan(0);
    const scored = await scoreRange(new DeskMemoryRepository(card), {
      clubId: CLUB_TEAM_ID,
      from: `${SEASON_MIN}-01-01`,
      to: `${SEASON_MAX}-12-31`,
      rules: defaultRules,
    });
    const paddingIds = new Set(padding.map((game) => game.gamePk));
    expect(scored.some((entry) => paddingIds.has(entry.gamePk))).toBe(false);
    const from = `${SEASON_MIN}-01-01`;
    const to = `${SEASON_MAX}-12-31`;
    const report = rollup(scored, { from, to, rulesHash: rulesHash(defaultRules) });
    const headline = scorecardHeadline(report);
    expect(headline).toContain(`n = ${report.n}`);
    expect(headline).toContain(`from ${from} to ${to}`);
    expect(headline).toBe(
      "Down-call accuracy 0.917 on n = 12 from 2023-01-01 to 2025-12-31 (11 hits, 1 miss).",
    );
  });
});
