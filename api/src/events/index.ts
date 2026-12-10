import { sharedPool } from "../db/pool.js";
import { type EventStore, memoryEvents, PostgresEventStore } from "./store.js";

export { acceptEvent } from "./accept.js";
export {
  EVENT_NAMES,
  EVENT_PROPS,
  type EventName,
  FUNNEL_STEPS,
  type FunnelDay,
  type FunnelStep,
  funnel,
  type ParsedEvent,
  parseEvent,
} from "./parse.js";
export {
  type EventRow,
  type EventStore,
  MemoryEventStore,
  PostgresEventStore,
  retentionCutoff,
} from "./store.js";

export function openEventStore(env: NodeJS.ProcessEnv = process.env): EventStore {
  if ((env.DATA_MODE ?? "fixtures").trim() === "postgres" && env.DATABASE_URL) {
    return new PostgresEventStore(sharedPool(env.DATABASE_URL));
  }
  return memoryEvents();
}
