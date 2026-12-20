-- Published long posts get a readable address: /u/<member>/blog/<slug> or /p/<portal>/blog/<slug>.
-- The slug is unique within the member or portal that owns the post and survives title changes.
ALTER TABLE iveki.blog_posts ADD COLUMN scope_id uuid, ADD COLUMN slug text;

UPDATE iveki.blog_posts b SET scope_id = COALESCE(b.portal_id, c.author_id)
FROM iveki.content c WHERE c.id = b.content_id;

WITH base AS (
  SELECT b.content_id, b.scope_id,
    COALESCE(NULLIF(left(btrim(regexp_replace(lower(b.title), '[^a-z0-9]+', '-', 'g'), '-'), 80), ''), 'post') AS stem,
    b.published_at
  FROM iveki.blog_posts b WHERE b.published_at IS NOT NULL
), numbered AS (
  SELECT content_id, scope_id, stem,
    row_number() OVER (PARTITION BY scope_id, stem ORDER BY published_at, content_id) AS n
  FROM base
)
UPDATE iveki.blog_posts b
SET slug = CASE WHEN n.stem IN ('new', 'drafts') THEN n.stem || '-post' ELSE n.stem END || CASE WHEN n.n > 1 THEN '-' || n.n ELSE '' END
FROM numbered n WHERE n.content_id = b.content_id;

ALTER TABLE iveki.blog_posts ALTER COLUMN scope_id SET NOT NULL;
ALTER TABLE iveki.blog_posts ADD CONSTRAINT blog_posts_slug_format CHECK (slug IS NULL OR slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$');
CREATE UNIQUE INDEX blog_posts_scope_slug_idx ON iveki.blog_posts (scope_id, slug) WHERE slug IS NOT NULL;
