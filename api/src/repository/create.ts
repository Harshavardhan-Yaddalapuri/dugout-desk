import { sharedPool } from "../db/pool.js";
import { buildDeskCard } from "../seed/desk.js";
import { DeskMemoryRepository } from "./desk-memory.js";
import { FixtureRepository } from "./fixture.js";
import { PostgresRepository } from "./postgres.js";
import type { StatsRepository } from "./stats.js";

export type { IngestStamp } from "./stats.js";

export function createRepository(env: NodeJS.ProcessEnv = process.env): StatsRepository {
  const requested = env.DATA_MODE ?? "fixtures";
  const mode = requested.trim() === "" ? "fixtures" : requested.trim();
  if (mode === "fixtures") {
    if (env.FIXTURES_DIR) {
      return new FixtureRepository(env.FIXTURES_DIR);
    }
    return new DeskMemoryRepository(buildDeskCard());
  }
  if (mode === "postgres") {
    const databaseUrl = env.DATABASE_URL;
    if (!databaseUrl) {
      throw new Error("DATABASE_URL is required");
    }
    return new PostgresRepository(sharedPool(databaseUrl));
  }
  throw new Error(`unknown DATA_MODE ${mode}`);
}
