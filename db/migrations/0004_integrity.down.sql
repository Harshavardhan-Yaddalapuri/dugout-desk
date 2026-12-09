DROP TABLE IF EXISTS roster_snapshots;

ALTER TABLE roster_stints DROP CONSTRAINT IF EXISTS roster_stints_no_overlap;

ALTER TABLE pitches DROP CONSTRAINT IF EXISTS pitches_strikes_nonneg;
ALTER TABLE pitches DROP CONSTRAINT IF EXISTS pitches_balls_nonneg;
ALTER TABLE pitches DROP CONSTRAINT IF EXISTS pitches_zone_nonneg;
ALTER TABLE pitches DROP CONSTRAINT IF EXISTS pitches_spin_rate_nonneg;

ALTER TABLE appearances DROP CONSTRAINT IF EXISTS appearances_earned_runs_nonneg;
ALTER TABLE appearances DROP CONSTRAINT IF EXISTS appearances_runs_nonneg;
ALTER TABLE appearances DROP CONSTRAINT IF EXISTS appearances_batters_faced_nonneg;
ALTER TABLE appearances DROP CONSTRAINT IF EXISTS appearances_pitches_nonneg;

DROP EXTENSION IF EXISTS btree_gist;
