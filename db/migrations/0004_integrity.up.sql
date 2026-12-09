CREATE EXTENSION IF NOT EXISTS btree_gist;

ALTER TABLE appearances
  ADD CONSTRAINT appearances_pitches_nonneg CHECK (pitches IS NULL OR pitches >= 0),
  ADD CONSTRAINT appearances_batters_faced_nonneg CHECK (batters_faced IS NULL OR batters_faced >= 0),
  ADD CONSTRAINT appearances_runs_nonneg CHECK (runs IS NULL OR runs >= 0),
  ADD CONSTRAINT appearances_earned_runs_nonneg CHECK (earned_runs IS NULL OR earned_runs >= 0);

ALTER TABLE pitches
  ADD CONSTRAINT pitches_spin_rate_nonneg CHECK (spin_rate IS NULL OR spin_rate >= 0),
  ADD CONSTRAINT pitches_zone_nonneg CHECK (zone IS NULL OR zone >= 0),
  ADD CONSTRAINT pitches_balls_nonneg CHECK (balls IS NULL OR balls >= 0),
  ADD CONSTRAINT pitches_strikes_nonneg CHECK (strikes IS NULL OR strikes >= 0);

ALTER TABLE roster_stints
  ADD CONSTRAINT roster_stints_no_overlap
  EXCLUDE USING gist (
    person_id WITH =,
    roster_type WITH =,
    daterange(from_date, COALESCE(to_date, 'infinity'::date), '[]') WITH &&
  );

CREATE TABLE roster_snapshots (
  team_id integer NOT NULL REFERENCES teams (id),
  roster_type text NOT NULL,
  snapshot_date date NOT NULL,
  players jsonb NOT NULL,
  PRIMARY KEY (team_id, roster_type, snapshot_date)
);
