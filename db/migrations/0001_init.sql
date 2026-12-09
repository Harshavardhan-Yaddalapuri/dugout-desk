CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE TABLE IF NOT EXISTS season (
  year smallint PRIMARY KEY
);

CREATE TABLE IF NOT EXISTS team (
  id text PRIMARY KEY,
  name text NOT NULL,
  league text NOT NULL
);

CREATE TABLE IF NOT EXISTS park (
  id text PRIMARY KEY,
  name text NOT NULL
);

CREATE TABLE IF NOT EXISTS player (
  id text PRIMARY KEY,
  first text NOT NULL,
  last text NOT NULL,
  bats text,
  throws text
);

CREATE TABLE IF NOT EXISTS game (
  id text PRIMARY KEY,
  date date NOT NULL,
  game_seq smallint NOT NULL CHECK (game_seq IN (0, 1, 2)),
  season smallint NOT NULL REFERENCES season (year),
  home_team text NOT NULL REFERENCES team (id),
  away_team text NOT NULL REFERENCES team (id),
  park_id text NOT NULL REFERENCES park (id),
  home_runs smallint NOT NULL,
  away_runs smallint NOT NULL,
  source_commit text NOT NULL
);

CREATE TABLE IF NOT EXISTS event (
  id text PRIMARY KEY,
  game_id text NOT NULL REFERENCES game (id),
  season smallint NOT NULL REFERENCES season (year),
  inning smallint NOT NULL CHECK (inning BETWEEN 1 AND 30),
  half smallint NOT NULL CHECK (half IN (0, 1)),
  outs smallint NOT NULL CHECK (outs BETWEEN 0 AND 2),
  bases_state smallint NOT NULL CHECK (bases_state BETWEEN 0 AND 7),
  batter_id text REFERENCES player (id),
  pitcher_id text REFERENCES player (id),
  bat_hand text,
  pit_hand text,
  event_type text NOT NULL,
  is_pa boolean NOT NULL,
  is_ab boolean NOT NULL,
  hit_value smallint NOT NULL CHECK (hit_value BETWEEN 0 AND 4),
  rbi smallint NOT NULL,
  runs_on_play smallint NOT NULL,
  pitch_seq text,
  balls smallint CHECK (balls BETWEEN 0 AND 4),
  strikes smallint CHECK (strikes BETWEEN 0 AND 3),
  re_before double precision,
  re_after double precision,
  run_value double precision
);

CREATE TABLE IF NOT EXISTS run_expectancy (
  season smallint NOT NULL REFERENCES season (year),
  bases_state smallint NOT NULL CHECK (bases_state BETWEEN 0 AND 7),
  outs smallint NOT NULL CHECK (outs BETWEEN 0 AND 2),
  re double precision NOT NULL,
  PRIMARY KEY (season, bases_state, outs)
);

CREATE TABLE IF NOT EXISTS ingest_run (
  id bigserial PRIMARY KEY,
  source_commit text NOT NULL,
  started timestamptz NOT NULL,
  finished timestamptz NOT NULL,
  rows jsonb NOT NULL,
  checksum jsonb NOT NULL
);

CREATE INDEX IF NOT EXISTS event_season_batter_idx ON event (season, batter_id);
CREATE INDEX IF NOT EXISTS event_season_pitcher_idx ON event (season, pitcher_id);
CREATE INDEX IF NOT EXISTS event_season_bases_outs_idx ON event (season, bases_state, outs);
CREATE INDEX IF NOT EXISTS event_game_idx ON event (game_id);
CREATE INDEX IF NOT EXISTS player_name_trgm_idx ON player USING gin ((first || ' ' || last) gin_trgm_ops);
