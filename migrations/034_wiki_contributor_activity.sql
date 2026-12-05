CREATE INDEX wiki_article_revision_contributor_idx
  ON iveki.wiki_article_revisions (author_id, content_id, created_at DESC, revision DESC)
  WHERE revision > 1;
