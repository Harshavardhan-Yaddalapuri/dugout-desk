CREATE TABLE plate_appearances (
  game_pk bigint NOT NULL REFERENCES games (game_pk),
  at_bat_index integer NOT NULL,
  batter_id integer NOT NULL REFERENCES people (id),
  pitcher_id integer NOT NULL REFERENCES people (id),
  bat_side text NOT NULL CHECK (bat_side IN ('L', 'R')),
  pitch_hand text NOT NULL CHECK (pitch_hand IN ('L', 'R')),
  event_type text NOT NULL,
  on_base boolean NOT NULL,
  counts_in_obp boolean NOT NULL,
  PRIMARY KEY (game_pk, at_bat_index)
);

CREATE INDEX plate_appearances_batter_idx ON plate_appearances (batter_id);

CREATE INDEX plate_appearances_pitcher_idx ON plate_appearances (pitcher_id);
