-- Drafts based on the current published revision should no longer appear publicly.
UPDATE iveki.content c
SET publication = 'draft'
FROM iveki.wiki_articles a
WHERE c.id = a.content_id
  AND c.kind = 'article' AND c.publication = 'published'
  AND c.visibility = 'public' AND c.moderation = 'visible'
  AND EXISTS (
    SELECT 1 FROM iveki.wiki_drafts d
    WHERE d.article_id = a.content_id AND d.fields ->> 'revision' = a.current_revision::text
  );
