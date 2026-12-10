ALTER TABLE alert_deliveries
  ADD COLUMN abandoned_at timestamptz;

DROP MATERIALIZED VIEW board_appearances;

CREATE TABLE board_refresh (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  refreshed_at timestamptz NOT NULL
);

INSERT INTO board_refresh (id, refreshed_at) VALUES (true, clock_timestamp());

CREATE MATERIALIZED VIEW board_appearances AS
SELECT
  a.id,
  a.game_pk,
  a.person_id,
  a.team_id,
  a.sequence,
  a.is_starter,
  a.innings,
  a.batters_faced,
  a.pitches,
  a.runs,
  a.earned_runs,
  g.official_date,
  g.start_time_utc,
  g.season,
  r.refreshed_at
FROM appearances a
INNER JOIN games g ON g.game_pk = a.game_pk
CROSS JOIN board_refresh r
WITH DATA;

CREATE UNIQUE INDEX board_appearances_id_idx ON board_appearances (id);

CREATE INDEX board_appearances_person_date_idx
  ON board_appearances (person_id, official_date);
