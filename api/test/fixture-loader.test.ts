import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { FixtureHashError, FixtureMissingError, verifyFixtures } from "../src/fixtures/dataset.js";

function tempDir(): string {
  return mkdtempSync(path.join(tmpdir(), "dugout-fixtures-"));
}

describe("fixture loader", () => {
  it("rejects a sha256 mismatch and names the file", () => {
    const dir = tempDir();
    writeFileSync(path.join(dir, "sample.json"), "{}\n");
    writeFileSync(
      path.join(dir, "manifest.json"),
      `${JSON.stringify({
        files: [
          {
            path: "sample.json",
            url: "synthetic://sample",
            fetched_at: "2026-12-09T00:00:00.000Z",
            sha256: "deadbeef",
            bytes: 3,
            note: "bad",
          },
        ],
      })}\n`,
    );
    expect(() => verifyFixtures(dir)).toThrow(FixtureHashError);
    try {
      verifyFixtures(dir);
    } catch (error) {
      expect(error).toBeInstanceOf(FixtureHashError);
      expect((error as FixtureHashError).filePath).toBe(path.join(dir, "sample.json"));
    }
  });

  it("names the path when a fixture is missing", () => {
    const dir = tempDir();
    writeFileSync(
      path.join(dir, "manifest.json"),
      `${JSON.stringify({
        files: [
          {
            path: "missing.json",
            url: "synthetic://missing",
            fetched_at: "2026-12-09T00:00:00.000Z",
            sha256: "abc",
            bytes: 1,
            note: "missing",
          },
        ],
      })}\n`,
    );
    expect(() => verifyFixtures(dir)).toThrow(FixtureMissingError);
    try {
      verifyFixtures(dir);
    } catch (error) {
      expect(error).toBeInstanceOf(FixtureMissingError);
      expect((error as FixtureMissingError).filePath).toContain("missing.json");
    }
  });
});
