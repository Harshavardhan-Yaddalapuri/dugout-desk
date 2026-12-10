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

  it("names Postgres 16 through Docker or a local install", () => {
    const readme = readFileSync(path.join(repoRoot(), "README.md"), "utf8");
    const requirements = readme.split("\n").find((line) => line.startsWith("You need "));
    expect(requirements).toBe("You need Node 22, pnpm 9, and Postgres 16 (Docker or local).");
  });

  it("says the how page is checked against glossary terms", () => {
    const hld = readFileSync(path.join(repoRoot(), "docs/hld.md"), "utf8");
    expect(hld).not.toContain("every word in `docs/glossary.md`");
    expect(hld).toContain("defined term");
  });

  it("does not claim an as-of date index on scorecard entries", () => {
    const schema = readFileSync(path.join(repoRoot(), "docs/schema.md"), "utf8");
    expect(schema).not.toContain("scorecard_entries_as_of_date_idx");
  });

  it("describes the backtest scorecard as its own three-game toy", () => {
    const readme = readFileSync(path.join(repoRoot(), "README.md"), "utf8");
    expect(readme).toContain("syntheticScorecard");
    expect(readme).not.toContain("on that same synthetic season");
  });

  it("matches Ada's plate appearances in the recorded feed", () => {
    const hld = readFileSync(path.join(repoRoot(), "docs/hld.md"), "utf8");
    expect(hld).toContain("four left-side");
    expect(hld).toContain("right-side walk");
    expect(hld).not.toContain("stored once from the left and once from the right");
  });

  it("says scoreSeason refits generateSeason rows", () => {
    const hld = readFileSync(path.join(repoRoot(), "docs/hld.md"), "utf8");
    expect(hld).toContain("generateSeason");
    expect(hld).not.toContain("every stored plate appearance");
  });

  it("lists listPlateAppearances on the StatsRepository block", () => {
    const lld = readFileSync(path.join(repoRoot(), "docs/lld.md"), "utf8");
    const start = lld.indexOf("```ts\nping()");
    const end = lld.indexOf("```", start + 4);
    const block = lld.slice(start, end);
    expect(block).toContain("listPlateAppearances(beforeDate?: string)");
  });

  it("says the matchup drops a pitcher who has started", () => {
    const changelog = readFileSync(path.join(repoRoot(), "CHANGELOG.md"), "utf8");
    const d17 = changelog.slice(
      changelog.indexOf("## 2026-12-09 D17"),
      changelog.indexOf("## 2026-12-09 D16"),
    );
    expect(d17).toContain("isStarter");
    expect(d17).not.toContain("except the day's starter");
  });

  it("does not export two different Hand aliases", () => {
    const root = repoRoot();
    const filter = readFileSync(path.join(root, "api/src/domain/filter.ts"), "utf8");
    const types = readFileSync(path.join(root, "api/src/domain/types.ts"), "utf8");
    const exportsHand = (source: string) => /^export type Hand =/m.test(source);
    expect(exportsHand(filter) && exportsHand(types)).toBe(false);
  });
});
