CREATE TABLE alerts (
  id uuid PRIMARY KEY,
  rule text NOT NULL,
  state text NOT NULL CHECK (state IN ('firing', 'resolved')),
  fired_at timestamptz NOT NULL,
  resolved_at timestamptz,
  detail text NOT NULL
);

CREATE UNIQUE INDEX alerts_one_firing_idx ON alerts (rule) WHERE state = 'firing';

CREATE INDEX alerts_open_fired_idx ON alerts (fired_at DESC) WHERE state = 'firing';
