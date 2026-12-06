ALTER TABLE iveki.wiki_articles
  ADD COLUMN article_status text NOT NULL DEFAULT 'published'
    CHECK (article_status IN ('published', 'stub', 'wanted'));

CREATE INDEX wiki_articles_status_idx
  ON iveki.wiki_articles (article_status, content_id)
  WHERE article_status <> 'published';

ALTER TABLE iveki.portals
  ADD COLUMN wiki_seed_yaml text NOT NULL DEFAULT '';
