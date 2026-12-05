ALTER TABLE iveki.portals ADD COLUMN wiki_enabled boolean NOT NULL DEFAULT false;

UPDATE iveki.portals p SET wiki_enabled = true
WHERE EXISTS (SELECT 1 FROM iveki.wiki_portal_articles w WHERE w.portal_id = p.id);

ALTER TABLE iveki.wiki_categories
  ADD COLUMN portal_id uuid REFERENCES iveki.portals (id) ON DELETE CASCADE,
  ADD COLUMN scope_id uuid GENERATED ALWAYS AS (COALESCE(portal_id, '00000000-0000-0000-0000-000000000000'::uuid)) STORED,
  DROP CONSTRAINT wiki_categories_parent_id_fkey,
  DROP CONSTRAINT wiki_categories_slug_key,
  ADD UNIQUE (id, scope_id),
  ADD UNIQUE (scope_id, slug),
  ADD FOREIGN KEY (parent_id, scope_id) REFERENCES iveki.wiki_categories (id, scope_id);

DROP INDEX iveki.wiki_category_root_name;
DROP INDEX iveki.wiki_category_child_name;
CREATE UNIQUE INDEX wiki_category_root_name ON iveki.wiki_categories (scope_id, lower(name)) WHERE parent_id IS NULL;
CREATE UNIQUE INDEX wiki_category_child_name ON iveki.wiki_categories (parent_id, lower(name)) WHERE parent_id IS NOT NULL;

ALTER TABLE iveki.wiki_article_categories
  ADD COLUMN scope_id uuid GENERATED ALWAYS AS ('00000000-0000-0000-0000-000000000000'::uuid) STORED,
  DROP CONSTRAINT wiki_article_categories_category_id_fkey,
  ADD FOREIGN KEY (category_id, scope_id) REFERENCES iveki.wiki_categories (id, scope_id);

ALTER TABLE iveki.wiki_portal_articles
  ADD COLUMN category_id uuid,
  ADD FOREIGN KEY (category_id, portal_id) REFERENCES iveki.wiki_categories (id, scope_id);

CREATE INDEX wiki_portal_category_articles ON iveki.wiki_portal_articles (portal_id, category_id, content_id)
  WHERE category_id IS NOT NULL;
