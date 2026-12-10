import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { repoRoot } from "../src/paths.js";

function filesIn(dir: string): string[] {
  const found: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) {
      found.push(...filesIn(full));
    } else if (name.endsWith(".ts")) {
      found.push(full);
    }
  }
  return found;
}

describe("pool seam", () => {
  it("creates pools only in the shared client and cli scripts", () => {
    const root = path.join(repoRoot(), "api", "src");
    const offenders = filesIn(root).filter((file) => {
      const relative = path.relative(root, file);
      if (relative === path.join("db", "client.ts") || relative === path.join("db", "pool.ts")) {
        return false;
      }
      if (relative.startsWith(`cli${path.sep}`)) {
        return false;
      }
      return readFileSync(file, "utf8").includes("createPool(");
    });
    expect(offenders).toEqual([]);
  });
});
