ALTER TABLE alert_deliveries DROP COLUMN IF EXISTS abandoned_at;

DROP MATERIALIZED VIEW IF EXISTS board_appearances;
DROP TABLE IF EXISTS board_refresh;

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
  g.season
FROM appearances a
INNER JOIN games g ON g.game_pk = a.game_pk
WITH DATA;

CREATE UNIQUE INDEX board_appearances_id_idx ON board_appearances (id);

CREATE INDEX board_appearances_person_date_idx
  ON board_appearances (person_id, official_date);
