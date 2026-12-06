ALTER TABLE iveki.wiki_portal_articles
  ADD COLUMN pinned_revision integer CHECK (pinned_revision IS NULL OR pinned_revision > 0),
  ADD COLUMN added_at timestamptz NOT NULL DEFAULT now();

ALTER TABLE iveki.wiki_portal_articles
  ADD CONSTRAINT wiki_portal_articles_pinned_revision_fkey
  FOREIGN KEY (content_id, pinned_revision)
  REFERENCES iveki.wiki_article_revisions (content_id, revision);

CREATE INDEX wiki_portal_articles_content_idx
  ON iveki.wiki_portal_articles (content_id, added_at DESC);

ALTER TABLE iveki.wiki_articles
  ADD COLUMN forked_from_article_id uuid REFERENCES iveki.wiki_articles (content_id) ON DELETE SET NULL,
  ADD COLUMN forked_from_revision integer CHECK (forked_from_revision IS NULL OR forked_from_revision > 0);

CREATE INDEX wiki_articles_fork_parent_idx
  ON iveki.wiki_articles (forked_from_article_id)
  WHERE forked_from_article_id IS NOT NULL;
