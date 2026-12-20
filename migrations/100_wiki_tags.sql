-- Wiki tags: free-form labels that can have several parents (a graph, not a tree).
-- Looking up a tag includes everything under it. Categories stay until the code has moved to tags.
CREATE TABLE iveki.wiki_tags (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  portal_id uuid REFERENCES iveki.portals (id) ON DELETE CASCADE,
  scope_id uuid GENERATED ALWAYS AS (COALESCE(portal_id, '00000000-0000-0000-0000-000000000000'::uuid)) STORED,
  slug text NOT NULL CHECK (char_length(slug) <= 80 AND slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 80),
  description text NOT NULL DEFAULT '' CHECK (char_length(description) <= 400),
  UNIQUE (id, scope_id),
  UNIQUE (scope_id, slug)
);
CREATE UNIQUE INDEX wiki_tag_name ON iveki.wiki_tags (scope_id, lower(name));

CREATE TABLE iveki.wiki_tag_parents (
  tag_id uuid NOT NULL,
  parent_id uuid NOT NULL,
  scope_id uuid NOT NULL,
  PRIMARY KEY (tag_id, parent_id),
  CHECK (tag_id <> parent_id),
  FOREIGN KEY (tag_id, scope_id) REFERENCES iveki.wiki_tags (id, scope_id) ON DELETE CASCADE,
  FOREIGN KEY (parent_id, scope_id) REFERENCES iveki.wiki_tags (id, scope_id) ON DELETE CASCADE
);
CREATE INDEX wiki_tag_children ON iveki.wiki_tag_parents (parent_id, tag_id);

CREATE TABLE iveki.wiki_article_tags (
  content_id uuid NOT NULL REFERENCES iveki.wiki_articles (content_id) ON DELETE CASCADE,
  tag_id uuid NOT NULL REFERENCES iveki.wiki_tags (id) ON DELETE CASCADE,
  PRIMARY KEY (content_id, tag_id)
);
CREATE INDEX wiki_tag_articles ON iveki.wiki_article_tags (tag_id, content_id);

-- A tag may not become its own ancestor.
CREATE FUNCTION iveki.wiki_tag_parent_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (
    WITH RECURSIVE above AS (
      SELECT NEW.parent_id AS id
      UNION
      SELECT p.parent_id FROM iveki.wiki_tag_parents p JOIN above a ON p.tag_id = a.id
    ) SELECT 1 FROM above WHERE id = NEW.tag_id
  ) THEN
    RAISE EXCEPTION 'A tag cannot be its own ancestor' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER wiki_tag_parent_guard BEFORE INSERT OR UPDATE ON iveki.wiki_tag_parents
  FOR EACH ROW EXECUTE FUNCTION iveki.wiki_tag_parent_guard();

-- Copies categories into tags (same id, same parent) and category assignments into article tags.
-- Safe to run again: it only adds what is missing. Used by this migration and by the move to tags.
CREATE FUNCTION iveki.sync_wiki_tags_from_categories() RETURNS void LANGUAGE sql AS $$
  -- Category names only have to differ under one parent, tag names are unique across a whole scope. When two
  -- categories would share a tag name, the later one gets its parent's name appended ("History (Asia)").
  INSERT INTO iveki.wiki_tags (id, portal_id, slug, name, description)
    SELECT id, portal_id, slug,
      CASE WHEN same_name > 1 OR taken THEN named || CASE WHEN same_named > 1 THEN ' ' || same_named ELSE '' END ELSE name END, description
    FROM (
      SELECT c.id, c.portal_id, c.slug, c.name, c.description,
        left(c.name, 80 - char_length(' (' || COALESCE(p.name, 'tag') || ')')) || ' (' || COALESCE(p.name, 'tag') || ')' AS named,
        row_number() OVER (PARTITION BY c.scope_id, lower(c.name) ORDER BY c.id) AS same_name,
        row_number() OVER (PARTITION BY c.scope_id, lower(COALESCE(p.name, 'tag') || c.name) ORDER BY c.id) AS same_named,
        EXISTS (SELECT 1 FROM iveki.wiki_tags t WHERE t.scope_id = c.scope_id AND lower(t.name) = lower(c.name)) AS taken
      FROM iveki.wiki_categories c
      LEFT JOIN iveki.wiki_categories p ON p.id = c.parent_id
      WHERE NOT EXISTS (SELECT 1 FROM iveki.wiki_tags t WHERE t.id = c.id)
    ) fresh
    ORDER BY id
    ON CONFLICT (scope_id, lower(name)) DO NOTHING;
  INSERT INTO iveki.wiki_tag_parents (tag_id, parent_id, scope_id)
    SELECT c.id, c.parent_id, c.scope_id FROM iveki.wiki_categories c WHERE c.parent_id IS NOT NULL
      AND EXISTS (SELECT 1 FROM iveki.wiki_tags t WHERE t.id = c.id)
      AND EXISTS (SELECT 1 FROM iveki.wiki_tags t WHERE t.id = c.parent_id)
    ON CONFLICT DO NOTHING;
  INSERT INTO iveki.wiki_article_tags (content_id, tag_id)
    SELECT content_id, category_id FROM iveki.wiki_article_categories WHERE category_id IN (SELECT id FROM iveki.wiki_tags)
    ON CONFLICT DO NOTHING;
  INSERT INTO iveki.wiki_article_tags (content_id, tag_id)
    SELECT content_id, category_id FROM iveki.wiki_portal_articles WHERE category_id IN (SELECT id FROM iveki.wiki_tags)
    ON CONFLICT DO NOTHING;
$$;
SELECT iveki.sync_wiki_tags_from_categories();
