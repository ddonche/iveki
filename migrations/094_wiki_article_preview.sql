-- A separately written quick explanation for an article, shown in link previews.
-- A revision that does not touch the preview leaves preview_set false, so the latest set value carries forward.
ALTER TABLE iveki.wiki_article_revisions
  ADD COLUMN preview jsonb,
  ADD COLUMN preview_set boolean NOT NULL DEFAULT false;
