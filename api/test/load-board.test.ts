import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { repoRoot } from "../src/paths.js";

describe("board load", () => {
  it("records a p95 under 150 ms", () => {
    const body = JSON.parse(readFileSync(`${repoRoot()}/results/load-board.json`, "utf8")) as {
      n: number;
      concurrency: number;
      p95: number;
      non2xx: number;
      sha: string;
    };
    expect(body.n).toBe(2000);
    expect(body.concurrency).toBe(20);
    expect(body.non2xx).toBe(0);
    expect(body.p95).toBeLessThan(150);
    expect(body.sha).toMatch(/^[0-9a-f]{40}$/);
  });
});
