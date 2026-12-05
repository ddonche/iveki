ALTER TABLE iveki.wiki_article_revisions
  ADD COLUMN infobox jsonb CHECK (jsonb_typeof(infobox) = 'object');
