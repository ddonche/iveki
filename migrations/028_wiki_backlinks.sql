CREATE TABLE iveki.wiki_backlinks (
  target_path text NOT NULL,
  source_id uuid NOT NULL REFERENCES iveki.wiki_articles (content_id) ON DELETE CASCADE,
  PRIMARY KEY (target_path, source_id)
);

CREATE INDEX wiki_backlinks_source_idx ON iveki.wiki_backlinks (source_id);
