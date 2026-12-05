ALTER TABLE iveki.wiki_pattern_revisions
  ADD COLUMN orientation text NOT NULL DEFAULT 'vertical'
  CHECK (orientation IN ('vertical', 'horizontal'));
