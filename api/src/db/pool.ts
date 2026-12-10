import type pg from "pg";
import { createPool } from "./client.js";

const SLOT = Symbol.for("dugout.pg.pools");

type Slot = Map<string, pg.Pool>;

function pools(): Slot {
  const host = globalThis as typeof globalThis & { [SLOT]?: Slot };
  if (!host[SLOT]) {
    host[SLOT] = new Map();
  }
  return host[SLOT];
}

export async function closeSharedPools(): Promise<void> {
  const slot = pools();
  const open = [...slot.values()];
  slot.clear();
  await Promise.all(open.map((pool) => pool.end()));
}

export function sharedPool(databaseUrl: string): pg.Pool {
  const cached = pools().get(databaseUrl);
  if (cached) {
    return cached;
  }
  const created = createPool(databaseUrl);
  pools().set(databaseUrl, created);
  return created;
}
