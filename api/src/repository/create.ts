import { createPool } from "../db/client.js";
import { defaultFixturesDir } from "../paths.js";
import { FixtureRepository } from "./fixture.js";
import { PostgresRepository } from "./postgres.js";
import type { StatsRepository } from "./stats.js";

export function createRepository(env: NodeJS.ProcessEnv = process.env): StatsRepository {
  const requested = env.DATA_MODE ?? "fixtures";
  const mode = requested.trim() === "" ? "fixtures" : requested.trim();
  if (mode === "fixtures") {
    return new FixtureRepository(env.FIXTURES_DIR ?? defaultFixturesDir());
  }
  if (mode === "postgres") {
    const databaseUrl = env.DATABASE_URL;
    if (!databaseUrl) {
      throw new Error("DATABASE_URL is required");
    }
    return new PostgresRepository(createPool(databaseUrl));
  }
  throw new Error(`unknown DATA_MODE ${mode}`);
}
