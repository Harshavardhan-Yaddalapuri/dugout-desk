import { readFileSync } from "node:fs";
import path from "node:path";
import { isRecord } from "../json.js";
import type { CachedBody, CacheStore } from "../mlb/client.js";

type FixtureFile = { url: string; path: string };

export class FixtureStore implements CacheStore {
  constructor(private readonly dir: string) {}

  async get(url: string): Promise<CachedBody | null> {
    const file = this.files().find((row) => row.url === url);
    if (!file) {
      return null;
    }
    const body = readFileSync(path.join(this.dir, file.path));
    return { status: 200, body: new Uint8Array(body) };
  }

  async put(): Promise<void> {
    throw new Error("fixture store is read-only");
  }

  urls(): string[] {
    return this.files().map((row) => row.url);
  }

  private files(): FixtureFile[] {
    let text: string;
    try {
      text = readFileSync(path.join(this.dir, "manifest.json"), "utf8");
    } catch {
      return [];
    }
    const parsed: unknown = JSON.parse(text);
    if (!isRecord(parsed) || !Array.isArray(parsed.files)) {
      return [];
    }
    const files: FixtureFile[] = [];
    for (const row of parsed.files) {
      if (isRecord(row) && typeof row.url === "string" && typeof row.path === "string") {
        files.push({ url: row.url, path: row.path });
      }
    }
    return files;
  }
}
