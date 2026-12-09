import { readFileSync } from "node:fs";
import path from "node:path";

function repoRoot(): string {
  return path.resolve(process.cwd(), "..");
}

export function readNotice(): string {
  return readFileSync(path.join(repoRoot(), "fixtures/evidence/copyright.txt"), "utf8");
}

export function readGlossary(): string {
  return readFileSync(path.join(repoRoot(), "docs/glossary.md"), "utf8");
}
