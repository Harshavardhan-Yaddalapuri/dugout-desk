ALTER TABLE errors
  ADD COLUMN source text NOT NULL DEFAULT 'server'
  CHECK (source IN ('server', 'client'));
