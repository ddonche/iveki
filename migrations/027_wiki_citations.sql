ALTER TABLE iveki.wiki_article_revisions
  ADD COLUMN citations jsonb NOT NULL DEFAULT '{"style":"numbered","sources":[]}'
  CHECK (jsonb_typeof(citations) = 'object');
