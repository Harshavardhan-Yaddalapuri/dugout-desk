CREATE TABLE pitcher_constraints (
  id uuid PRIMARY KEY,
  person_id integer NOT NULL REFERENCES people (id),
  kind text NOT NULL CHECK (kind IN ('pitch_cap', 'no_back_to_back', 'max_appearances_in_days')),
  value integer,
  window_days integer,
  starts_on date NOT NULL,
  ends_on date,
  reason text NOT NULL,
  source text NOT NULL,
  CHECK (ends_on IS NULL OR ends_on >= starts_on)
);

CREATE INDEX pitcher_constraints_active_idx ON pitcher_constraints (starts_on, ends_on);
