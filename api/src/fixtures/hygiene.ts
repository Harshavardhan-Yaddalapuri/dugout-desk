import { readdirSync, statSync } from "node:fs";
import path from "node:path";
import { FIXTURE_BYTE_CAP } from "../config.js";

const RAW_PREFIXES = [".cache/", "data/raw/"];

export function oversizedFixtures(dir: string): string[] {
  const found: string[] = [];
  walk(dir, dir, found);
  return found;
}

function walk(root: string, dir: string, found: string[]): void {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(root, full, found);
      continue;
    }
    const bytes = statSync(full).size;
    if (bytes > FIXTURE_BYTE_CAP) {
      found.push(`${path.relative(root, full)} (${bytes} bytes)`);
    }
  }
}

export function trackedRawPaths(files: readonly string[]): string[] {
  return files.filter((file) =>
    RAW_PREFIXES.some((prefix) => file === prefix.slice(0, -1) || file.startsWith(prefix)),
  );
}
