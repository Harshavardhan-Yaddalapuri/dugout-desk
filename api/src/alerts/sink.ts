import type pg from "pg";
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
  pendingWebhooks(): Promise<PendingWebhook[]>;
  recordWebhook(rule: string, state: "firing" | "resolved", delivered: boolean): Promise<void>;
}

type StoredAlert = AlertRow & {
  webhookAttempts: number;
  deliveredAt: string | null;
};

export class MemoryAlertSink implements AlertSink {
  readonly rows: StoredAlert[] = [];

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
        this.rows.push({
          id: crypto.randomUUID(),
          rule: transition.rule,
          state: "firing",
          firedAt: transition.at,
          resolvedAt: null,
          detail: transition.detail,
          webhookAttempts: 0,
          deliveredAt: null,
        });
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
      firing.webhookAttempts = 0;
      firing.deliveredAt = null;
    }
  }

  async pendingWebhooks(): Promise<PendingWebhook[]> {
    return this.rows
      .filter(
        (row) => row.deliveredAt === null && row.webhookAttempts > 0 && row.webhookAttempts < 3,
      )
      .map((row) => ({
        rule: row.rule,
        state: row.state,
        at: row.state === "resolved" ? (row.resolvedAt ?? row.firedAt) : row.firedAt,
        detail: row.detail,
        attempts: row.webhookAttempts,
      }));
  }

  async recordWebhook(
    rule: string,
    state: "firing" | "resolved",
    delivered: boolean,
  ): Promise<void> {
    const row = [...this.rows].reverse().find((item) => item.rule === rule && item.state === state);
    if (!row) {
      return;
    }
    row.webhookAttempts += 1;
    if (delivered) {
      row.deliveredAt = new Date().toISOString();
    }
  }

  async list(): Promise<AlertRow[]> {
    return this.rows.map((row) => ({
      id: row.id,
      rule: row.rule,
      state: row.state,
      firedAt: row.firedAt,
      resolvedAt: row.resolvedAt,
      detail: row.detail,
    }));
  }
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
    for (const transition of transitions) {
      if (transition.state === "firing") {
        await this.pool.query(
          `INSERT INTO alerts (id, rule, state, fired_at, detail)
           SELECT $1, $2, 'firing', $3, $4
           WHERE NOT EXISTS (
             SELECT 1 FROM alerts WHERE rule = $2 AND state = 'firing'
           )`,
          [crypto.randomUUID(), transition.rule, transition.at, transition.detail],
        );
        continue;
      }
      await this.pool.query(
        `UPDATE alerts
         SET state = 'resolved', resolved_at = $2, detail = $3,
             webhook_attempts = 0, delivered_at = NULL
         WHERE rule = $1 AND state = 'firing'`,
        [transition.rule, transition.at, transition.detail],
      );
    }
  }

  async pendingWebhooks(): Promise<PendingWebhook[]> {
    const result = await this.pool.query<{
      rule: string;
      state: "firing" | "resolved";
      at: Date;
      detail: string;
      webhook_attempts: number;
    }>(
      `SELECT rule, state,
              CASE WHEN state = 'resolved' THEN COALESCE(resolved_at, fired_at) ELSE fired_at END AS at,
              detail, webhook_attempts
       FROM alerts
       WHERE delivered_at IS NULL AND webhook_attempts > 0 AND webhook_attempts < 3
       ORDER BY fired_at`,
    );
    return result.rows.map((row) => ({
      rule: row.rule,
      state: row.state,
      at: row.at.toISOString(),
      detail: row.detail,
      attempts: row.webhook_attempts,
    }));
  }

  async recordWebhook(
    rule: string,
    state: "firing" | "resolved",
    delivered: boolean,
  ): Promise<void> {
    await this.pool.query(
      `UPDATE alerts
       SET webhook_attempts = webhook_attempts + 1,
           delivered_at = CASE WHEN $3 THEN now() ELSE NULL END
       WHERE rule = $1 AND state = $2`,
      [rule, state, delivered],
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
