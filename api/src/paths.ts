import path from "node:path";
import { fileURLToPath } from "node:url";

export function repoRoot(): string {
  return path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
}

export function defaultFixturesDir(): string {
  return path.join(repoRoot(), "fixtures");
}

export function defaultCacheDir(): string {
  return path.join(repoRoot(), ".cache", "mlb");
}

export function migrationsDir(): string {
  return path.join(repoRoot(), "db", "migrations");
}
