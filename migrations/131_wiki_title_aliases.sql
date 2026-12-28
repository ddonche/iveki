-- A retitled article keeps its address. Its current title is recorded as an automatic alias so links written with that title reach it.
-- Automatic aliases are kept apart from the ones members type.

ALTER TABLE iveki.wiki_article_aliases ADD COLUMN automatic boolean NOT NULL DEFAULT false;

WITH titles AS (
  SELECT a.content_id, a.address_scope, a.slug AS address, r.title,
    rtrim(left(btrim(regexp_replace(replace(regexp_replace(lower(normalize(r.title, NFKD)),
      '[\u0300-\u036f]', '', 'g'), '&', ' and '), '[^a-z0-9]+', '-', 'g'), '-'), 80), '-') AS slug
  FROM iveki.wiki_articles a
  JOIN iveki.wiki_article_revisions r ON r.content_id = a.content_id AND r.revision = a.current_revision
), named AS (
  SELECT content_id, address_scope, address, title,
    CASE WHEN slug IN ('articles', 'categories', 'category', 'contribute', 'local', 'new', 'patterns', 'seed', 'stubs', 'subject', 'tag', 'subjects', 'wanted')
      THEN slug || '-article' ELSE slug END AS slug
  FROM titles
)
INSERT INTO iveki.wiki_article_aliases (content_id, address_scope, alias_slug, alias_title, automatic)
SELECT content_id, address_scope, slug, title, true FROM named
WHERE slug <> '' AND slug <> address
ON CONFLICT (content_id, alias_slug) DO NOTHING;
