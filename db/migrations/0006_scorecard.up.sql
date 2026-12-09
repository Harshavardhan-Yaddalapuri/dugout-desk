CREATE TABLE scorecard_entries (
  game_pk bigint NOT NULL REFERENCES games (game_pk),
  person_id integer NOT NULL REFERENCES people (id),
  as_of_date date NOT NULL,
  verdict text NOT NULL CHECK (verdict IN ('Available', 'Limited', 'Down')),
  driving_rule text,
  appeared boolean NOT NULL,
  pitches integer CHECK (pitches IS NULL OR pitches >= 0),
  outcome text NOT NULL CHECK (outcome IN ('hit', 'miss', 'unjudged', 'incomplete')),
  rules_hash text NOT NULL,
  PRIMARY KEY (game_pk, person_id, rules_hash)
);

CREATE INDEX scorecard_entries_as_of_date_idx ON scorecard_entries (as_of_date);
