import {
  bigserial,
  boolean,
  date,
  doublePrecision,
  jsonb,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
} from "drizzle-orm/pg-core";

export const season = pgTable("season", {
  year: smallint("year").primaryKey(),
});

export const team = pgTable("team", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  league: text("league").notNull(),
});

export const park = pgTable("park", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
});

export const player = pgTable("player", {
  id: text("id").primaryKey(),
  first: text("first").notNull(),
  last: text("last").notNull(),
  bats: text("bats"),
  throws: text("throws"),
});

export const game = pgTable("game", {
  id: text("id").primaryKey(),
  date: date("date").notNull(),
  gameSeq: smallint("game_seq").notNull(),
  season: smallint("season").notNull(),
  homeTeam: text("home_team").notNull(),
  awayTeam: text("away_team").notNull(),
  parkId: text("park_id").notNull(),
  homeRuns: smallint("home_runs").notNull(),
  awayRuns: smallint("away_runs").notNull(),
  sourceCommit: text("source_commit").notNull(),
});

export const event = pgTable("event", {
  id: text("id").primaryKey(),
  gameId: text("game_id").notNull(),
  season: smallint("season").notNull(),
  inning: smallint("inning").notNull(),
  half: smallint("half").notNull(),
  outs: smallint("outs").notNull(),
  basesState: smallint("bases_state").notNull(),
  batterId: text("batter_id"),
  pitcherId: text("pitcher_id"),
  batHand: text("bat_hand"),
  pitHand: text("pit_hand"),
  eventType: text("event_type").notNull(),
  isPa: boolean("is_pa").notNull(),
  isAb: boolean("is_ab").notNull(),
  hitValue: smallint("hit_value").notNull(),
  rbi: smallint("rbi").notNull(),
  runsOnPlay: smallint("runs_on_play").notNull(),
  pitchSeq: text("pitch_seq"),
  balls: smallint("balls"),
  strikes: smallint("strikes"),
  reBefore: doublePrecision("re_before"),
  reAfter: doublePrecision("re_after"),
  runValue: doublePrecision("run_value"),
});

export const runExpectancy = pgTable(
  "run_expectancy",
  {
    season: smallint("season").notNull(),
    basesState: smallint("bases_state").notNull(),
    outs: smallint("outs").notNull(),
    re: doublePrecision("re").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.season, table.basesState, table.outs] }),
  ],
);

export const ingestRun = pgTable("ingest_run", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  sourceCommit: text("source_commit").notNull(),
  started: timestamp("started", {
    withTimezone: true,
    mode: "string",
  }).notNull(),
  finished: timestamp("finished", {
    withTimezone: true,
    mode: "string",
  }).notNull(),
  rows: jsonb("rows").notNull(),
  checksum: jsonb("checksum").notNull(),
});
