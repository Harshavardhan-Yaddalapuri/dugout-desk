import { createHash } from "node:crypto";
import { asc, desc, eq, type SQL, sql } from "drizzle-orm";
import { type Database, mapDatabaseError } from "../db/client.js";
import {
  game,
  ingestRun,
  player,
  runExpectancy,
  season,
  team,
} from "../db/schema.js";
import {
  type BasesFilter,
  type Hand,
  type HomeAway,
  type Role,
  type SplitFilter,
  type Subject,
} from "../domain/filter.js";
import type { Counting } from "../domain/rates.js";
import { type RateLine, rateLine } from "../domain/rates.js";
import { capLimit } from "./guards.js";

export type PlayerRecord = {
  id: string;
  first: string;
  last: string;
  bats: string | null;
  throws: string | null;
};

export type GameRecord = {
  id: string;
  date: string;
  gameSeq: number;
  season: number;
  homeTeam: string;
  awayTeam: string;
  parkId: string;
  homeRuns: number;
  awayRuns: number;
};

export type SplitPayload = Counting &
  RateLine & {
    provenance: {
      sourceCommit: string;
      queryHash: string;
      rowCount: number;
      ms: number;
    };
  };

async function read<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    mapDatabaseError(error);
  }
}

export async function listSeasons(db: Database): Promise<number[]> {
  const rows = await read(() =>
    db.select({ year: season.year }).from(season).orderBy(asc(season.year)),
  );
  return rows.map((row) => row.year);
}

export async function getPlayer(
  db: Database,
  id: string,
): Promise<PlayerRecord | null> {
  const rows = await read(() =>
    db.select().from(player).where(eq(player.id, id)).limit(1),
  );
  const row = rows[0];
  if (!row) {
    return null;
  }
  return row;
}

export async function searchPlayers(
  db: Database,
  q: string,
  limit: number,
): Promise<PlayerRecord[]> {
  const capped = capLimit("search", limit);
  const needle = q.trim();
  if (needle.length === 0) {
    return [];
  }
  const pattern = `%${needle.replaceAll("%", "").replaceAll("_", "")}%`;
  const result = await read(() =>
    db.execute(sql`
      SELECT id, first, last, bats, throws
      FROM player
      WHERE (first || ' ' || last) ILIKE ${pattern}
         OR id ILIKE ${pattern}
      ORDER BY similarity(first || ' ' || last, ${needle}) DESC, id
      LIMIT ${capped}
    `),
  );
  return result.rows.map(playerFromRow);
}

export async function listGames(
  db: Database,
  teamId: string,
  seasonYear: number,
): Promise<GameRecord[]> {
  const cap = capLimit("games", 200);
  const rows = await read(() =>
    db
      .select()
      .from(game)
      .where(
        sql`${game.season} = ${seasonYear} AND (${game.homeTeam} = ${teamId} OR ${game.awayTeam} = ${teamId})`,
      )
      .orderBy(asc(game.date), asc(game.gameSeq))
      .limit(cap),
  );
  return rows.map((row) => ({
    id: row.id,
    date: String(row.date),
    gameSeq: row.gameSeq,
    season: row.season,
    homeTeam: row.homeTeam,
    awayTeam: row.awayTeam,
    parkId: row.parkId,
    homeRuns: row.homeRuns,
    awayRuns: row.awayRuns,
  }));
}

export async function listRunExpectancy(
  db: Database,
  seasonYear: number,
): Promise<{ basesState: number; outs: number; re: number }[]> {
  const rows = await read(() =>
    db
      .select()
      .from(runExpectancy)
      .where(eq(runExpectancy.season, seasonYear))
      .orderBy(asc(runExpectancy.basesState), asc(runExpectancy.outs)),
  );
  return rows.map((row) => ({
    basesState: row.basesState,
    outs: row.outs,
    re: row.re,
  }));
}

export async function resolveSubject(
  db: Database,
  subjectId: string | null | undefined,
): Promise<Subject> {
  if (subjectId == null || subjectId === "") {
    return { kind: "league" };
  }
  const teams = await read(() =>
    db
      .select({ id: team.id })
      .from(team)
      .where(eq(team.id, subjectId))
      .limit(1),
  );
  if (teams.length > 0) {
    return { kind: "team", id: subjectId };
  }
  return { kind: "player", id: subjectId };
}

export async function splitStats(
  db: Database,
  filter: SplitFilter,
): Promise<SplitPayload> {
  const started = performance.now();
  const conditions = splitConditions(filter);
  const where = sql.join(conditions, sql` AND `);
  const result = await read(() =>
    db.execute(sql`
      SELECT
        count(*)::int AS rows,
        count(*) FILTER (WHERE e.is_pa)::int AS pa,
        count(*) FILTER (WHERE e.is_ab)::int AS ab,
        count(*) FILTER (WHERE e.hit_value > 0)::int AS h,
        count(*) FILTER (WHERE e.hit_value = 4)::int AS hr,
        count(*) FILTER (WHERE e.hit_value = 1)::int AS singles,
        count(*) FILTER (WHERE e.hit_value = 2)::int AS doubles,
        count(*) FILTER (WHERE e.hit_value = 3)::int AS triples,
        count(*) FILTER (WHERE e.event_type IN ('walk', 'intent_walk'))::int AS bb,
        count(*) FILTER (WHERE e.event_type = 'intent_walk')::int AS ibb,
        count(*) FILTER (WHERE e.event_type = 'hit_by_pitch')::int AS hbp,
        count(*) FILTER (WHERE e.event_type = 'sac_fly')::int AS sf,
        count(*) FILTER (WHERE e.event_type = 'strikeout')::int AS so,
        coalesce(sum(e.run_value), 0)::float8 AS re_runs
      FROM event e
      JOIN game g ON g.id = e.game_id
      WHERE ${where}
    `),
  );
  const row = result.rows[0] ?? {};
  const counts: Counting = {
    pa: num(row, "pa"),
    ab: num(row, "ab"),
    h: num(row, "h"),
    hr: num(row, "hr"),
    bb: num(row, "bb"),
    ibb: num(row, "ibb"),
    hbp: num(row, "hbp"),
    sf: num(row, "sf"),
    singles: num(row, "singles"),
    doubles: num(row, "doubles"),
    triples: num(row, "triples"),
    so: num(row, "so"),
    reRuns: num(row, "re_runs"),
  };
  const rates = rateLine(counts);
  const sourceCommit = await latestCommit(db);
  return {
    ...counts,
    ...rates,
    provenance: {
      sourceCommit,
      queryHash: hashFilter(filter),
      rowCount: num(row, "rows"),
      ms: Math.round(performance.now() - started),
    },
  };
}

export type LeaderMetric = "AVG" | "OPS" | "HR" | "WOBA" | "RE_RUNS";

export async function leaderboard(
  db: Database,
  input: {
    role: Role;
    season: number;
    metric: LeaderMetric;
    limit: number;
    minPa: number;
  },
): Promise<
  { rank: number; player: PlayerRecord; pa: number; value: number | null }[]
> {
  const limit = capLimit("leaderboard", input.limit);
  const column = input.role === "BATTER" ? sql`e.batter_id` : sql`e.pitcher_id`;
  const result = await read(() =>
    db.execute(sql`
      SELECT p.id, p.first, p.last, p.bats, p.throws,
        count(*) FILTER (WHERE e.is_pa)::int AS pa,
        count(*) FILTER (WHERE e.is_ab)::int AS ab,
        count(*) FILTER (WHERE e.hit_value > 0)::int AS h,
        count(*) FILTER (WHERE e.hit_value = 4)::int AS hr,
        count(*) FILTER (WHERE e.hit_value = 1)::int AS singles,
        count(*) FILTER (WHERE e.hit_value = 2)::int AS doubles,
        count(*) FILTER (WHERE e.hit_value = 3)::int AS triples,
        count(*) FILTER (WHERE e.event_type IN ('walk', 'intent_walk'))::int AS bb,
        count(*) FILTER (WHERE e.event_type = 'intent_walk')::int AS ibb,
        count(*) FILTER (WHERE e.event_type = 'hit_by_pitch')::int AS hbp,
        count(*) FILTER (WHERE e.event_type = 'sac_fly')::int AS sf,
        count(*) FILTER (WHERE e.event_type = 'strikeout')::int AS so,
        coalesce(sum(e.run_value), 0)::float8 AS re_runs
      FROM event e
      JOIN player p ON p.id = ${column}
      WHERE e.season = ${input.season} AND ${column} IS NOT NULL
      GROUP BY p.id
    `),
  );
  const ranked = result.rows
    .map((row) => {
      const counts: Counting = {
        pa: num(row, "pa"),
        ab: num(row, "ab"),
        h: num(row, "h"),
        hr: num(row, "hr"),
        bb: num(row, "bb"),
        ibb: num(row, "ibb"),
        hbp: num(row, "hbp"),
        sf: num(row, "sf"),
        singles: num(row, "singles"),
        doubles: num(row, "doubles"),
        triples: num(row, "triples"),
        so: num(row, "so"),
        reRuns: num(row, "re_runs"),
      };
      const rates = rateLine(counts);
      return {
        player: playerFromRow(row),
        pa: counts.pa,
        value: metricValue(input.metric, counts, rates),
      };
    })
    .filter((row) => row.pa >= input.minPa)
    .sort(
      (left, right) =>
        (right.value ?? -Infinity) - (left.value ?? -Infinity) ||
        left.player.id.localeCompare(right.player.id),
    );
  return ranked
    .slice(0, limit)
    .map((row, index) => ({ rank: index + 1, ...row }));
}

function metricValue(
  metric: LeaderMetric,
  counts: Counting,
  rates: RateLine,
): number | null {
  switch (metric) {
    case "AVG":
      return rates.avg;
    case "OPS":
      return rates.ops;
    case "HR":
      return counts.hr;
    case "WOBA":
      return rates.woba;
    case "RE_RUNS":
      return counts.reRuns;
    default: {
      const never: never = metric;
      return never;
    }
  }
}

function splitConditions(filter: SplitFilter): SQL[] {
  const parts: SQL[] = [
    sql`e.season IN (${sql.join(
      filter.seasons.map((year) => sql`${year}`),
      sql`, `,
    )})`,
  ];
  const subject = filter.subject;
  switch (subject.kind) {
    case "league":
      parts.push(sql`TRUE`);
      break;
    case "player":
      parts.push(
        filter.role === "BATTER"
          ? sql`e.batter_id = ${subject.id}`
          : sql`e.pitcher_id = ${subject.id}`,
      );
      break;
    case "team": {
      const batting = sql`((e.half = 1 AND g.home_team = ${subject.id}) OR (e.half = 0 AND g.away_team = ${subject.id}))`;
      parts.push(filter.role === "BATTER" ? batting : sql`NOT ${batting}`);
      break;
    }
    default: {
      const never: never = subject;
      throw new Error(String(never));
    }
  }
  if (filter.batterHand) {
    parts.push(sql`e.bat_hand = ${filter.batterHand}`);
  }
  if (filter.pitcherHand) {
    parts.push(sql`e.pit_hand = ${filter.pitcherHand}`);
  }
  if (filter.basesState) {
    parts.push(basesSql(filter.basesState));
  }
  if (filter.outs && filter.outs.length > 0) {
    parts.push(
      sql`e.outs IN (${sql.join(
        filter.outs.map((out) => sql`${out}`),
        sql`, `,
      )})`,
    );
  }
  if (filter.inningFrom !== null) {
    parts.push(sql`e.inning >= ${filter.inningFrom}`);
  }
  if (filter.inningTo !== null) {
    parts.push(sql`e.inning <= ${filter.inningTo}`);
  }
  if (filter.homeAway) {
    parts.push(homeAwaySql(filter.role, filter.homeAway));
  }
  if (filter.parkId) {
    parts.push(sql`g.park_id = ${filter.parkId}`);
  }
  return parts;
}

function basesSql(filter: BasesFilter): SQL {
  switch (filter) {
    case "EMPTY":
      return sql`e.bases_state = 0`;
    case "LOADED":
      return sql`e.bases_state = 7`;
    case "FIRST":
      return sql`(e.bases_state & 1) <> 0`;
    case "SECOND":
      return sql`(e.bases_state & 2) <> 0`;
    case "THIRD":
      return sql`(e.bases_state & 4) <> 0`;
    case "RISP":
      return sql`(e.bases_state & 6) <> 0`;
    default: {
      const never: never = filter;
      return never;
    }
  }
}

function homeAwaySql(role: Role, homeAway: HomeAway): SQL {
  const atHome = role === "BATTER" ? sql`e.half = 1` : sql`e.half = 0`;
  return homeAway === "HOME" ? atHome : sql`NOT (${atHome})`;
}

async function latestCommit(db: Database): Promise<string> {
  const rows = await db
    .select({ sourceCommit: ingestRun.sourceCommit })
    .from(ingestRun)
    .orderBy(desc(ingestRun.finished))
    .limit(1);
  return rows[0]?.sourceCommit ?? "unknown";
}

function hashFilter(filter: SplitFilter): string {
  return createHash("sha256").update(JSON.stringify(filter)).digest("hex");
}

function num(row: object, key: string): number {
  const value = (row as Record<string, unknown>)[key];
  if (typeof value === "number") {
    return value;
  }
  if (typeof value === "string" && value !== "") {
    return Number(value);
  }
  return 0;
}

function playerFromRow(row: object): PlayerRecord {
  const record = row as Record<string, unknown>;
  return {
    id: String(record.id),
    first: String(record.first ?? ""),
    last: String(record.last ?? ""),
    bats: record.bats == null ? null : String(record.bats),
    throws: record.throws == null ? null : String(record.throws),
  };
}
