ALTER TABLE games
  ADD COLUMN venue_name text,
  ADD COLUMN home_probable_id integer REFERENCES people (id),
  ADD COLUMN away_probable_id integer REFERENCES people (id);
