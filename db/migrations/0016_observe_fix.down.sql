ALTER TABLE alerts DROP COLUMN IF EXISTS delivered_at;
ALTER TABLE alerts DROP COLUMN IF EXISTS webhook_attempts;
ALTER TABLE request_metrics DROP COLUMN IF EXISTS histogram;
