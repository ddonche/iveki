-- Migrate legacy bookmarks into each member's default private "Bookmarks" notebook.

INSERT INTO iveki.notebooks (owner_id, slug, title, description, kind, visibility, accent)
SELECT DISTINCT b.account_id, 'bookmarks', 'Bookmarks', 'Your private saved items.', 'collection', 'private', 'slate'
FROM iveki.bookmarks b
ON CONFLICT (owner_id, slug) DO NOTHING;

INSERT INTO iveki.notebook_folders (notebook_id, title, sort_mode, position)
SELECT n.id, 'Inbox', 'recent', 0
FROM iveki.notebooks n
WHERE n.slug = 'bookmarks'
  AND NOT EXISTS (SELECT 1 FROM iveki.notebook_folders f WHERE f.notebook_id = n.id);

WITH bookmark_folders AS (
  SELECT DISTINCT ON (n.owner_id)
    n.owner_id,
    n.id AS notebook_id,
    f.id AS folder_id
  FROM iveki.notebooks n
  JOIN iveki.notebook_folders f ON f.notebook_id = n.id
  WHERE n.slug = 'bookmarks'
  ORDER BY n.owner_id, f.position ASC, f.created_at ASC
)
INSERT INTO iveki.notebook_items (notebook_id, folder_id, added_by, item_type, target_url, target_id, title, note, position)
SELECT
  bf.notebook_id,
  bf.folder_id,
  b.account_id,
  CASE
    WHEN c.kind = 'topic' THEN 'topic'
    WHEN c.kind = 'article' THEN 'wiki'
    ELSE 'post'
  END AS item_type,
  CASE
    WHEN c.kind = 'topic' AND p.slug IS NOT NULL AND cat.slug IS NOT NULL
      THEN '/p/' || p.slug || '/forum/' || cat.slug || '/topic/' || c.id
    WHEN c.kind = 'article'
      THEN '/article/' || c.id
    ELSE '/post/' || c.id
  END AS target_url,
  c.id AS target_id,
  left(
    COALESCE(
      NULLIF(btrim(ft.title), ''),
      NULLIF(btrim(wr.title), ''),
      NULLIF(btrim(regexp_replace(po.body, '\s+', ' ', 'g')), ''),
      'Saved item'
    ),
    200
  ) AS title,
  '',
  0
FROM iveki.bookmarks b
JOIN bookmark_folders bf ON bf.owner_id = b.account_id
JOIN iveki.content c ON c.id = b.content_id
  AND c.publication = 'published'
  AND c.visibility = 'public'
  AND c.moderation = 'visible'
LEFT JOIN iveki.posts po ON po.content_id = c.id
LEFT JOIN iveki.forum_topics ft ON ft.content_id = c.id
LEFT JOIN iveki.forum_categories cat ON cat.id = ft.category_id
LEFT JOIN iveki.portals p ON p.id = cat.portal_id
LEFT JOIN iveki.wiki_articles wa ON wa.content_id = c.id
LEFT JOIN iveki.wiki_article_revisions wr ON wr.content_id = wa.content_id AND wr.revision = wa.current_revision
WHERE c.kind IN ('post', 'topic', 'article')
  AND NOT EXISTS (
    SELECT 1 FROM iveki.notebook_items existing
    WHERE existing.notebook_id = bf.notebook_id AND existing.target_id = c.id
  );
