import type pg from "pg";
import type { CacheStore, MlbClient } from "../mlb/client.js";
import { scheduleByDateUrl } from "../mlb/endpoints.js";
import { assertSeasonDate } from "../mlb/record.js";
import { assertCalendarDate } from "../mlb/window.js";
import type { StatsWriter } from "../repository/writer.js";
import { ingestDate } from "./date.js";
import { dayBefore, eachDate } from "./dates.js";

export type SeasonCount = { games: number; appearances: number; pitches: number };

export async function backfill(input: {
  from: string;
  to: string;
  client: MlbClient;
  cache: CacheStore;
  writer: StatsWriter;
  live: boolean;
  finishedAt: string;
}): Promise<{ ingested: string[]; skipped: string[] }> {
  const ingested: string[] = [];
  const skipped: string[] = [];
  for (const date of eachDate(input.from, input.to)) {
    const loaded = await loadDate(date, input);
    if (loaded) {
      ingested.push(date);
    } else {
      skipped.push(date);
    }
  }
  await input.writer.recordRun({
    kind: "backfill",
    fromDate: input.from,
    toDate: input.to,
    finishedAt: input.finishedAt,
  });
  return { ingested, skipped };
}

export async function refresh(input: {
  date: string;
  client: MlbClient;
  cache: CacheStore;
  writer: StatsWriter;
  live: boolean;
  finishedAt: string;
}): Promise<{ ingested: string[]; skipped: string[] }> {
  assertSeasonDate(input.date);
  const dates = datesForRefresh(input.date);
  const ingested: string[] = [];
  const skipped: string[] = [];
  for (const date of dates) {
    const loaded = await loadDate(date, input);
    if (loaded) {
      ingested.push(date);
    } else {
      skipped.push(date);
    }
  }
  await input.writer.recordRun({
    kind: "refresh",
    fromDate: dates[0] ?? input.date,
    toDate: input.date,
    finishedAt: input.finishedAt,
  });
  return { ingested, skipped };
}

export function datesForRefresh(date: string): string[] {
  const previous = dayBefore(date);
  try {
    assertCalendarDate(previous);
    return [previous, date];
  } catch {
    return [date];
  }
}

export async function seasonCounts(pool: pg.Pool): Promise<Record<string, SeasonCount>> {
  const counts: Record<string, SeasonCount> = {
    "2023": { games: 0, appearances: 0, pitches: 0 },
    "2024": { games: 0, appearances: 0, pitches: 0 },
    "2025": { games: 0, appearances: 0, pitches: 0 },
  };
  const result = await pool.query<{
    season: string;
    games: number;
    appearances: number;
    pitches: number;
  }>(
    `SELECT g.season::text AS season,
            count(DISTINCT g.game_pk)::int AS games,
            count(DISTINCT a.id)::int AS appearances,
            count(p.pitch_number)::int AS pitches
     FROM games g
     LEFT JOIN appearances a ON a.game_pk = g.game_pk
     LEFT JOIN pitches p ON p.appearance_id = a.id
     GROUP BY g.season
     ORDER BY g.season`,
  );
  for (const row of result.rows) {
    counts[row.season] = {
      games: row.games,
      appearances: row.appearances,
      pitches: row.pitches,
    };
  }
  return counts;
}

async function loadDate(
  date: string,
  input: {
    client: MlbClient;
    cache: CacheStore;
    writer: StatsWriter;
    live: boolean;
  },
): Promise<boolean> {
  const cached = await input.cache.get(scheduleByDateUrl(date));
  if (!cached && !input.live) {
    return false;
  }
  await ingestDate(date, input.client, input.writer);
  return true;
}
