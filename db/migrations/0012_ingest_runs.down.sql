DROP INDEX IF EXISTS ingest_runs_ok_finished_idx;
DROP INDEX IF EXISTS ingest_runs_finished_idx;

ALTER TABLE ingest_runs DROP CONSTRAINT IF EXISTS ingest_runs_status_check;

UPDATE ingest_runs
SET finished_at = COALESCE(finished_at, started_at, now())
WHERE finished_at IS NULL;

ALTER TABLE ingest_runs ALTER COLUMN finished_at SET NOT NULL;

ALTER TABLE ingest_runs
  DROP COLUMN IF EXISTS source,
  DROP COLUMN IF EXISTS started_at,
  DROP COLUMN IF EXISTS status,
  DROP COLUMN IF EXISTS rows,
  DROP COLUMN IF EXISTS error_class;
