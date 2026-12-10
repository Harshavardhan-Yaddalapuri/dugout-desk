ALTER TABLE ingest_runs
  ADD COLUMN source text,
  ADD COLUMN started_at timestamptz,
  ADD COLUMN status text NOT NULL DEFAULT 'ok',
  ADD COLUMN rows integer,
  ADD COLUMN error_class text;

ALTER TABLE ingest_runs
  ADD CONSTRAINT ingest_runs_status_check CHECK (status IN ('ok', 'failed', 'running'));

ALTER TABLE ingest_runs ALTER COLUMN finished_at DROP NOT NULL;

CREATE INDEX ingest_runs_finished_idx ON ingest_runs (finished_at DESC);

CREATE INDEX ingest_runs_ok_finished_idx ON ingest_runs (finished_at DESC)
  WHERE status = 'ok';
