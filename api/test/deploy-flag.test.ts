import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const deployNames = new Set([
  "vercel.json",
  "Dockerfile",
  "dockerfile",
  "fly.toml",
  "wrangler.toml",
  "railway.toml",
  "railway.json",
  "render.yaml",
  "netlify.toml",
  "app.yaml",
  "docker-compose.yml",
]);

function files(dir: string): string[] {
  const found: string[] = [];
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name === ".git" || name === ".next") {
      continue;
    }
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) {
      found.push(...files(full));
      continue;
    }
    const relative = path.relative(root, full);
    if (relative.startsWith(`.github${path.sep}`) || deployNames.has(name)) {
      found.push(full);
    }
  }
  return found;
}

describe("test route flag", () => {
  it("is not set by a workflow or a deploy file", () => {
    const hits = files(root).filter((file) =>
      readFileSync(file, "utf8").includes("DUGOUT_TEST_ROUTES"),
    );
    expect(hits).toEqual([]);
  });
});
