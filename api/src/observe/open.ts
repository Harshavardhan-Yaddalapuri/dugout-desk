import { sharedPool } from "../db/pool.js";
import {
  type ErrorStore,
  MemoryErrorStore,
  MemoryMetricsStore,
  type MetricsStore,
  PostgresErrorStore,
  PostgresMetricsStore,
} from "./stores.js";

const ERRORS = Symbol.for("dugout.errors.memory");
const METRICS = Symbol.for("dugout.metrics.memory");

export function openErrorStore(env: NodeJS.ProcessEnv = process.env): ErrorStore {
  if ((env.DATA_MODE ?? "fixtures").trim() === "postgres" && env.DATABASE_URL) {
    return new PostgresErrorStore(sharedPool(env.DATABASE_URL));
  }
  const host = globalThis as typeof globalThis & { [ERRORS]?: MemoryErrorStore };
  if (!host[ERRORS]) {
    host[ERRORS] = new MemoryErrorStore();
  }
  return host[ERRORS];
}

export function openMetricsStore(env: NodeJS.ProcessEnv = process.env): MetricsStore {
  if ((env.DATA_MODE ?? "fixtures").trim() === "postgres" && env.DATABASE_URL) {
    return new PostgresMetricsStore(sharedPool(env.DATABASE_URL));
  }
  const host = globalThis as typeof globalThis & { [METRICS]?: MemoryMetricsStore };
  if (!host[METRICS]) {
    host[METRICS] = new MemoryMetricsStore();
  }
  return host[METRICS];
}
