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
  INSERT INTO iveki.wiki_tags (id, portal_id, slug, name, description)
    SELECT id, portal_id, slug, name, description FROM iveki.wiki_categories
    ON CONFLICT DO NOTHING;
  INSERT INTO iveki.wiki_tag_parents (tag_id, parent_id, scope_id)
    SELECT id, parent_id, scope_id FROM iveki.wiki_categories WHERE parent_id IS NOT NULL
    ON CONFLICT DO NOTHING;
  INSERT INTO iveki.wiki_article_tags (content_id, tag_id)
    SELECT content_id, category_id FROM iveki.wiki_article_categories
    ON CONFLICT DO NOTHING;
  INSERT INTO iveki.wiki_article_tags (content_id, tag_id)
    SELECT content_id, category_id FROM iveki.wiki_portal_articles WHERE category_id IS NOT NULL
    ON CONFLICT DO NOTHING;
$$;
SELECT iveki.sync_wiki_tags_from_categories();
