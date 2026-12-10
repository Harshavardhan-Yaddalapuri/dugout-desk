CREATE TABLE alert_deliveries (
  id uuid PRIMARY KEY,
  alert_id uuid NOT NULL REFERENCES alerts (id) ON DELETE CASCADE,
  rule text NOT NULL,
  state text NOT NULL CHECK (state IN ('firing', 'resolved')),
  at timestamptz NOT NULL,
  detail text NOT NULL,
  attempts integer NOT NULL DEFAULT 0,
  delivered_at timestamptz,
  claim_token text,
  claimed_at timestamptz
);

CREATE INDEX alert_deliveries_pending_idx
  ON alert_deliveries (at)
  WHERE delivered_at IS NULL;
