import {
  bigint,
  boolean,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";

export const teams = pgTable("teams", {
  id: integer("id").primaryKey(),
  abbreviation: text("abbreviation").notNull(),
  league: text("league").notNull(),
  division: text("division").notNull(),
});

export const people = pgTable("people", {
  id: integer("id").primaryKey(),
  fullName: text("full_name").notNull(),
  bats: text("bats"),
  throws: text("throws"),
  primaryPosition: text("primary_position"),
  debut: date("debut", { mode: "string" }),
});

export const games = pgTable(
  "games",
  {
    gamePk: bigint("game_pk", { mode: "number" }).primaryKey(),
    officialDate: date("official_date", { mode: "string" }).notNull(),
    season: smallint("season").notNull(),
    gameType: text("game_type").notNull(),
    homeTeamId: integer("home_team_id").notNull(),
    awayTeamId: integer("away_team_id").notNull(),
    startTimeUtc: timestamp("start_time_utc", {
      withTimezone: true,
      mode: "string",
    }),
    venueId: integer("venue_id"),
    venueName: text("venue_name"),
    homeProbableId: integer("home_probable_id"),
    awayProbableId: integer("away_probable_id"),
    status: text("status").notNull(),
    doubleheaderFlag: text("doubleheader_flag").notNull(),
    resumedFromPk: bigint("resumed_from_pk", { mode: "number" }),
    confidencePadding: boolean("confidence_padding").notNull().default(false),
  },
  (table) => [index("games_official_date_idx").on(table.officialDate)],
);

export const appearances = pgTable(
  "appearances",
  {
    id: bigint("id", { mode: "number" }).primaryKey().generatedByDefaultAsIdentity(),
    gamePk: bigint("game_pk", { mode: "number" }).notNull(),
    personId: integer("person_id").notNull(),
    teamId: integer("team_id").notNull(),
    sequence: smallint("sequence").notNull(),
    isStarter: boolean("is_starter").notNull(),
    innings: numeric("innings", { precision: 4, scale: 1 }),
    battersFaced: integer("batters_faced"),
    pitches: integer("pitches"),
    runs: integer("runs"),
    earnedRuns: integer("earned_runs"),
  },
  (table) => [unique("appearances_game_person_unique").on(table.gamePk, table.personId)],
);

export const rosterStints = pgTable(
  "roster_stints",
  {
    id: bigint("id", { mode: "number" }).primaryKey().generatedByDefaultAsIdentity(),
    personId: integer("person_id").notNull(),
    teamId: integer("team_id").notNull(),
    fromDate: date("from_date", { mode: "string" }).notNull(),
    toDate: date("to_date", { mode: "string" }),
    rosterType: text("roster_type").notNull(),
    position: text("position").notNull(),
    statusCode: text("status_code"),
    statusDescription: text("status_description"),
  },
  (table) => [index("roster_stints_team_from_idx").on(table.teamId, table.fromDate)],
);

export const ingestRuns = pgTable("ingest_runs", {
  id: bigint("id", { mode: "number" }).primaryKey().generatedByDefaultAsIdentity(),
  kind: text("kind").notNull(),
  fromDate: date("from_date", { mode: "string" }),
  toDate: date("to_date", { mode: "string" }),
  finishedAt: timestamp("finished_at", { withTimezone: true, mode: "string" }),
  ok: boolean("ok").notNull(),
  source: text("source"),
  startedAt: timestamp("started_at", { withTimezone: true, mode: "string" }),
  status: text("status").notNull().default("ok"),
  rows: integer("rows"),
  errorClass: text("error_class"),
});

export const alerts = pgTable("alerts", {
  id: uuid("id").primaryKey(),
  rule: text("rule").notNull(),
  state: text("state").notNull(),
  firedAt: timestamp("fired_at", { withTimezone: true, mode: "string" }).notNull(),
  resolvedAt: timestamp("resolved_at", { withTimezone: true, mode: "string" }),
  detail: text("detail").notNull(),
});

export const rosterSnapshots = pgTable(
  "roster_snapshots",
  {
    teamId: integer("team_id").notNull(),
    rosterType: text("roster_type").notNull(),
    snapshotDate: date("snapshot_date", { mode: "string" }).notNull(),
    players: jsonb("players").notNull(),
  },
  (table) => [primaryKey({ columns: [table.teamId, table.rosterType, table.snapshotDate] })],
);

export const scorecardEntries = pgTable(
  "scorecard_entries",
  {
    gamePk: bigint("game_pk", { mode: "number" }).notNull(),
    personId: integer("person_id").notNull(),
    asOfDate: date("as_of_date", { mode: "string" }).notNull(),
    verdict: text("verdict").notNull(),
    drivingRule: text("driving_rule"),
    appeared: boolean("appeared").notNull(),
    pitches: integer("pitches"),
    outcome: text("outcome").notNull(),
    rulesHash: text("rules_hash").notNull(),
  },
  (table) => [primaryKey({ columns: [table.gamePk, table.personId, table.rulesHash] })],
);

export const plateAppearances = pgTable(
  "plate_appearances",
  {
    gamePk: bigint("game_pk", { mode: "number" }).notNull(),
    atBatIndex: integer("at_bat_index").notNull(),
    batterId: integer("batter_id").notNull(),
    pitcherId: integer("pitcher_id").notNull(),
    batSide: text("bat_side").notNull(),
    pitchHand: text("pitch_hand").notNull(),
    eventType: text("event_type").notNull(),
    onBase: boolean("on_base").notNull(),
    countsInObp: boolean("counts_in_obp").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.gamePk, table.atBatIndex] }),
    index("plate_appearances_batter_idx").on(table.batterId),
    index("plate_appearances_pitcher_idx").on(table.pitcherId),
  ],
);

export const pitches = pgTable(
  "pitches",
  {
    appearanceId: bigint("appearance_id", { mode: "number" }).notNull(),
    pitchNumber: smallint("pitch_number").notNull(),
    isPitch: boolean("is_pitch").notNull(),
    pitchType: text("pitch_type"),
    velocity: numeric("velocity", { precision: 4, scale: 1 }),
    spinRate: integer("spin_rate"),
    zone: smallint("zone"),
    result: text("result"),
    balls: smallint("balls"),
    strikes: smallint("strikes"),
  },
  (table) => [primaryKey({ columns: [table.appearanceId, table.pitchNumber] })],
);

export const reports = pgTable(
  "reports",
  {
    id: uuid("id").primaryKey(),
    cellPath: text("cell_path").notNull(),
    note: text("note"),
    valueShown: text("value_shown").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" }).notNull(),
  },
  (table) => [index("reports_created_at_idx").on(table.createdAt)],
);
