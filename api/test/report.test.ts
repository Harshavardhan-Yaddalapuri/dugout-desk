import { describe, expect, it } from "vitest";
import {
  escapeText,
  MemoryReportStore,
  ReportLimiter,
  submitReport,
} from "../src/reports/report.js";

const cell = "2024-06-18/2/pitches3d";

function lookup(path: string): Promise<string | null> {
  return Promise.resolve(path === cell ? "10" : null);
}

describe("submitReport", () => {
  it("stores a valid report and lists the cell path and timestamp", async () => {
    const store = new MemoryReportStore();
    const now = new Date("2024-06-18T18:00:00.000Z");
    const result = await submitReport({
      body: { cellPath: cell, note: "looks high" },
      clientKey: "client-a",
      now,
      store,
      lookup,
      limiter: new ReportLimiter(),
    });
    expect(result.status).toBe(201);
    const listed = await store.list();
    expect(listed).toHaveLength(1);
    expect(listed[0]?.cellPath).toBe(cell);
    expect(listed[0]?.createdAt).toBe(now.toISOString());
    expect(listed[0]?.valueShown).toBe("10");
    expect(listed[0]?.note).toBe("looks high");
    expect(Object.keys(listed[0] ?? {}).sort()).toEqual([
      "cellPath",
      "createdAt",
      "id",
      "note",
      "valueShown",
    ]);
  });

  it("rejects an unknown cell, a long note, and the 11th report in an hour", async () => {
    const store = new MemoryReportStore();
    const limiter = new ReportLimiter();
    const now = new Date("2024-06-18T18:00:00.000Z");
    const unknown = await submitReport({
      body: { cellPath: "2024-06-18/999/pitches3d" },
      clientKey: "client-b",
      now,
      store,
      lookup,
      limiter,
    });
    expect(unknown.status).toBe(400);
    const longNote = await submitReport({
      body: { cellPath: cell, note: "x".repeat(501) },
      clientKey: "client-b",
      now,
      store,
      lookup,
      limiter,
    });
    expect(longNote.status).toBe(400);
    for (let index = 0; index < 10; index += 1) {
      const saved = await submitReport({
        body: { cellPath: cell },
        clientKey: "client-c",
        now,
        store,
        lookup,
        limiter,
      });
      expect(saved.status).toBe(201);
    }
    const blocked = await submitReport({
      body: { cellPath: cell },
      clientKey: "client-c",
      now,
      store,
      lookup,
      limiter,
    });
    expect(blocked.status).toBe(429);
    expect(await store.list()).toHaveLength(10);
  });
});

describe("escapeText", () => {
  it("escapes html in a note", () => {
    expect(escapeText(`<script>alert("x")</script>`)).toBe(
      "&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;",
    );
  });
});
