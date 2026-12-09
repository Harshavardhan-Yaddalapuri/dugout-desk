CREATE TABLE reports (
  id uuid PRIMARY KEY,
  cell_path text NOT NULL,
  note text CHECK (note IS NULL OR char_length(note) <= 500),
  value_shown text NOT NULL,
  created_at timestamptz NOT NULL
);

CREATE INDEX reports_created_at_idx ON reports (created_at DESC);
