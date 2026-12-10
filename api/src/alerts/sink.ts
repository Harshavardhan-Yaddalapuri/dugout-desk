import type pg from "pg";
import { prefixSql } from "../observe/context.js";
import type { AlertTransition } from "./evaluate.js";

export type AlertRow = {
  id: string;
  rule: string;
  state: "firing" | "resolved";
  firedAt: string;
  resolvedAt: string | null;
  detail: string;
};

export type PendingWebhook = {
  id: string;
  rule: string;
  state: "firing" | "resolved";
  at: string;
  detail: string;
  attempts: number;
};

export interface AlertSink {
  openRules(): Promise<string[]>;
  apply(transitions: readonly AlertTransition[]): Promise<void>;
  list(): Promise<AlertRow[]>;
  claimWebhooks(token: string): Promise<PendingWebhook[]>;
  recordWebhook(id: string, delivered: boolean): Promise<void>;
}

const CLAIM_MS = 15_000;

type Delivery = {
  id: string;
  alertId: string;
  rule: string;
  state: "firing" | "resolved";
  at: string;
  detail: string;
  attempts: number;
  deliveredAt: string | null;
  claim: string | null;
  claimedAt: number | null;
};

function byTransition(left: PendingWebhook, right: PendingWebhook): number {
  const at = left.at.localeCompare(right.at);
  if (at !== 0) {
    return at;
  }
  return Number(left.state !== "firing") - Number(right.state !== "firing");
}

function pendingFrom(delivery: Delivery): PendingWebhook {
  return {
    id: delivery.id,
    rule: delivery.rule,
    state: delivery.state,
    at: delivery.at,
    detail: delivery.detail,
    attempts: delivery.attempts,
  };
}

export class MemoryAlertSink implements AlertSink {
  readonly rows: AlertRow[] = [];
  readonly deliveries: Delivery[] = [];

  async openRules(): Promise<string[]> {
    return this.rows.filter((row) => row.state === "firing").map((row) => row.rule);
  }

  async apply(transitions: readonly AlertTransition[]): Promise<void> {
    for (const transition of transitions) {
      if (transition.state === "firing") {
        const open = this.rows.some(
          (row) => row.rule === transition.rule && row.state === "firing",
        );
        if (open) {
          continue;
        }
        const id = crypto.randomUUID();
        this.rows.push({
          id,
          rule: transition.rule,
          state: "firing",
          firedAt: transition.at,
          resolvedAt: null,
          detail: transition.detail,
        });
        this.deliveries.push(newDelivery(id, transition));
        continue;
      }
      const firing = this.rows.find(
        (row) => row.rule === transition.rule && row.state === "firing",
      );
      if (!firing) {
        continue;
      }
      firing.state = "resolved";
      firing.resolvedAt = transition.at;
      firing.detail = transition.detail;
      this.deliveries.push(newDelivery(firing.id, transition));
    }
  }

  async claimWebhooks(token: string): Promise<PendingWebhook[]> {
    const now = Date.now();
    const claimed: PendingWebhook[] = [];
    for (const delivery of this.deliveries) {
      if (delivery.deliveredAt !== null || delivery.attempts >= 3) {
        continue;
      }
      const held =
        delivery.claim !== null &&
        delivery.claimedAt !== null &&
        now - delivery.claimedAt < CLAIM_MS;
      if (held) {
        continue;
      }
      delivery.claim = token;
      delivery.claimedAt = now;
      claimed.push(pendingFrom(delivery));
    }
    claimed.sort(byTransition);
    return claimed;
  }

  async recordWebhook(id: string, delivered: boolean): Promise<void> {
    const delivery = this.deliveries.find((item) => item.id === id);
    if (!delivery) {
      return;
    }
    delivery.attempts += 1;
    delivery.claim = null;
    delivery.claimedAt = null;
    if (delivered) {
      delivery.deliveredAt = new Date().toISOString();
    }
  }

  async list(): Promise<AlertRow[]> {
    return this.rows.map((row) => ({ ...row }));
  }
}

function newDelivery(alertId: string, transition: AlertTransition): Delivery {
  return {
    id: crypto.randomUUID(),
    alertId,
    rule: transition.rule,
    state: transition.state,
    at: transition.at,
    detail: transition.detail,
    attempts: 0,
    deliveredAt: null,
    claim: null,
    claimedAt: null,
  };
}

export class PostgresAlertSink implements AlertSink {
  constructor(private readonly pool: pg.Pool) {}

  async openRules(): Promise<string[]> {
    const result = await this.pool.query<{ rule: string }>(
      "SELECT rule FROM alerts WHERE state = 'firing' ORDER BY fired_at",
    );
    return result.rows.map((row) => row.rule);
  }

  async apply(transitions: readonly AlertTransition[]): Promise<void> {
    const client = await this.pool.connect();
    try {
      await client.query(prefixSql("BEGIN"));
      for (const transition of transitions) {
        if (transition.state === "firing") {
          const inserted = await client.query<{ id: string }>(
            prefixSql(`INSERT INTO alerts (id, rule, state, fired_at, detail)
             SELECT $1, $2, 'firing', $3, $4
             WHERE NOT EXISTS (
               SELECT 1 FROM alerts WHERE rule = $2 AND state = 'firing'
             )
             RETURNING id`),
            [crypto.randomUUID(), transition.rule, transition.at, transition.detail],
          );
          const id = inserted.rows[0]?.id;
          if (id) {
            await insertDelivery(client, id, transition);
          }
          continue;
        }
        const updated = await client.query<{ id: string }>(
          prefixSql(`UPDATE alerts
           SET state = 'resolved', resolved_at = $2, detail = $3
           WHERE rule = $1 AND state = 'firing'
           RETURNING id`),
          [transition.rule, transition.at, transition.detail],
        );
        const id = updated.rows[0]?.id;
        if (id) {
          await insertDelivery(client, id, transition);
        }
      }
      await client.query(prefixSql("COMMIT"));
    } catch (error) {
      await client.query(prefixSql("ROLLBACK"));
      throw error;
    } finally {
      client.release();
    }
  }

  async claimWebhooks(token: string): Promise<PendingWebhook[]> {
    const result = await this.pool.query<{
      id: string;
      rule: string;
      state: "firing" | "resolved";
      at: Date;
      detail: string;
      attempts: number;
    }>(
      `WITH picked AS (
         SELECT id
         FROM alert_deliveries
         WHERE delivered_at IS NULL
           AND attempts < 3
           AND (claim_token IS NULL OR claimed_at < now() - interval '15 seconds')
         ORDER BY at ASC, CASE WHEN state = 'firing' THEN 0 ELSE 1 END
         FOR UPDATE SKIP LOCKED
       )
       UPDATE alert_deliveries AS delivery
       SET claim_token = $1, claimed_at = now()
       FROM picked
       WHERE delivery.id = picked.id
       RETURNING delivery.id, delivery.rule, delivery.state, delivery.at, delivery.detail, delivery.attempts`,
      [token],
    );
    return result.rows
      .map((row) => ({
        id: row.id,
        rule: row.rule,
        state: row.state,
        at: row.at.toISOString(),
        detail: row.detail,
        attempts: row.attempts,
      }))
      .sort(byTransition);
  }

  async recordWebhook(id: string, delivered: boolean): Promise<void> {
    await this.pool.query(
      `UPDATE alert_deliveries
       SET attempts = attempts + 1,
           delivered_at = CASE WHEN $2 THEN now() ELSE delivered_at END,
           claim_token = NULL,
           claimed_at = NULL
       WHERE id = $1`,
      [id, delivered],
    );
  }

  async list(): Promise<AlertRow[]> {
    const result = await this.pool.query<{
      id: string;
      rule: string;
      state: "firing" | "resolved";
      fired_at: Date;
      resolved_at: Date | null;
      detail: string;
    }>("SELECT id, rule, state, fired_at, resolved_at, detail FROM alerts ORDER BY fired_at");
    return result.rows.map((row) => ({
      id: row.id,
      rule: row.rule,
      state: row.state,
      firedAt: row.fired_at.toISOString(),
      resolvedAt: row.resolved_at ? row.resolved_at.toISOString() : null,
      detail: row.detail,
    }));
  }
}

async function insertDelivery(
  client: pg.PoolClient,
  alertId: string,
  transition: AlertTransition,
): Promise<void> {
  await client.query(
    prefixSql(`INSERT INTO alert_deliveries (id, alert_id, rule, state, at, detail)
     VALUES ($1, $2, $3, $4, $5, $6)`),
    [
      crypto.randomUUID(),
      alertId,
      transition.rule,
      transition.state,
      transition.at,
      transition.detail,
    ],
  );
}

export async function postAlerts(
  url: string,
  transitions: readonly AlertTransition[],
  fetchImpl: typeof fetch = fetch,
): Promise<void> {
  for (const transition of transitions) {
    const response = await fetchImpl(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        rule: transition.rule,
        state: transition.state,
        at: transition.at,
        detail: transition.detail,
      }),
      signal: AbortSignal.timeout(3_000),
    });
    if (!response.ok) {
      throw new Error(`alert webhook ${response.status}`);
    }
  }
}
