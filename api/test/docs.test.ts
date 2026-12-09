import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { repoRoot } from "../src/paths.js";

describe("docs match the code", () => {
  it("quotes the usage notice with the same bytes as the fixture", () => {
    const root = repoRoot();
    const notice = readFileSync(path.join(root, "fixtures/evidence/copyright.txt"), "utf8");
    const readme = readFileSync(path.join(root, "README.md"), "utf8");
    const start = readme.indexOf("```\nThe accounts");
    const end = readme.indexOf("\n```", start + 4);
    expect(start).toBeGreaterThan(-1);
    expect(`${readme.slice(start + 4, end)}\n`).toBe(notice);
  });

  it("describes body-hash cache files and text/plain storage", () => {
    const lld = readFileSync(path.join(repoRoot(), "docs/lld.md"), "utf8");
    expect(lld).toContain("SHA-256 of the body");
    expect(lld).toContain("valid JSON or text/plain");
    expect(lld).not.toContain("SHA-256 of the URL");
  });

  it("does not export two different Hand aliases", () => {
    const root = repoRoot();
    const filter = readFileSync(path.join(root, "api/src/domain/filter.ts"), "utf8");
    const types = readFileSync(path.join(root, "api/src/domain/types.ts"), "utf8");
    const exportsHand = (source: string) => /^export type Hand =/m.test(source);
    expect(exportsHand(filter) && exportsHand(types)).toBe(false);
  });
});
