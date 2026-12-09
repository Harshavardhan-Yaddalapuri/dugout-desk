import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("api manifest", () => {
  it("does not depend on an LLM SDK", () => {
    const manifest = JSON.parse(
      readFileSync(new URL("../package.json", import.meta.url), "utf8"),
    ) as {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };
    const names = [
      ...Object.keys(manifest.dependencies ?? {}),
      ...Object.keys(manifest.devDependencies ?? {}),
    ];
    const banned = [
      "openai",
      "@anthropic-ai/sdk",
      "langchain",
      "@langchain/core",
      "ai",
    ];
    for (const name of banned) {
      expect(names).not.toContain(name);
    }
  });
});
