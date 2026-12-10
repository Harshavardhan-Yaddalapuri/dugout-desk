CREATE TABLE events (
  id uuid PRIMARY KEY,
  name text NOT NULL,
  at timestamptz NOT NULL,
  props jsonb NOT NULL
);

CREATE INDEX events_name_at_idx ON events (name, at DESC);
