ALTER TABLE request_metrics
  ADD COLUMN histogram jsonb NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE alerts
  ADD COLUMN webhook_attempts integer NOT NULL DEFAULT 0,
  ADD COLUMN delivered_at timestamptz;
