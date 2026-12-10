import type pg from "pg";
import { LIST_ROW_CAP } from "../config.js";
import type { ParsedEvent } from "./parse.js";

export type EventRow = ParsedEvent & {
  id: string;
  at: string;
};

export interface EventStore {
  insert(row: EventRow): Promise<void>;
  list(): Promise<EventRow[]>;
  prune(before: string): Promise<void>;
}

const DAY = 86_400_000;
const RETENTION = 90 * DAY;

export function retentionCutoff(at: string): string {
  return new Date(Date.parse(at) - RETENTION).toISOString();
}

export class MemoryEventStore implements EventStore {
  readonly rows: EventRow[] = [];

  async insert(row: EventRow): Promise<void> {
    this.rows.push(row);
    await this.prune(retentionCutoff(row.at));
  }

  async list(): Promise<EventRow[]> {
    return this.rows.map((row) => ({ ...row, props: { ...row.props } }));
  }

  async prune(before: string): Promise<void> {
    const kept = this.rows.filter((row) => row.at >= before);
    this.rows.splice(0, this.rows.length, ...kept);
  }
}

export class PostgresEventStore implements EventStore {
  constructor(private readonly pool: pg.Pool) {}

  async insert(row: EventRow): Promise<void> {
    await this.pool.query(
      `INSERT INTO events (id, name, at, props) VALUES ($1, $2, $3, $4::jsonb)`,
      [row.id, row.name, row.at, JSON.stringify(row.props)],
    );
    await this.prune(retentionCutoff(row.at));
  }

  async list(): Promise<EventRow[]> {
    const result = await this.pool.query<{
      id: string;
      name: EventRow["name"];
      at: Date;
      props: Record<string, string>;
    }>(`SELECT id, name, at, props FROM events ORDER BY at LIMIT ${LIST_ROW_CAP}`);
    return result.rows.map((row) => ({
      id: row.id,
      name: row.name,
      at: row.at.toISOString(),
      props: row.props ?? {},
    }));
  }

  async prune(before: string): Promise<void> {
    await this.pool.query("DELETE FROM events WHERE at < $1", [before]);
  }
}

const SLOT = Symbol.for("dugout.events.memory");

export function memoryEvents(): MemoryEventStore {
  const host = globalThis as typeof globalThis & { [SLOT]?: MemoryEventStore };
  if (!host[SLOT]) {
    host[SLOT] = new MemoryEventStore();
  }
  return host[SLOT];
}
