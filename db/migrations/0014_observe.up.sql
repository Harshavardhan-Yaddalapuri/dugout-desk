CREATE TABLE errors (
  id uuid PRIMARY KEY,
  at timestamptz NOT NULL,
  release text NOT NULL,
  route text NOT NULL,
  error_class text NOT NULL,
  message text NOT NULL,
  request_id text NOT NULL
);

CREATE INDEX errors_at_idx ON errors (at DESC);

CREATE TABLE request_metrics (
  bucket timestamptz NOT NULL,
  route text NOT NULL,
  count integer NOT NULL,
  error_count integer NOT NULL,
  p50 integer NOT NULL,
  p95 integer NOT NULL,
  p99 integer NOT NULL,
  PRIMARY KEY (bucket, route)
);

CREATE INDEX request_metrics_bucket_idx ON request_metrics (bucket DESC);
