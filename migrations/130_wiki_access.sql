-- Who can read and edit the articles of a Creator-run portal's wiki.
-- public: anyone reads, any member edits. locked: anyone reads, the portal's owner and the people they name edit.
-- hidden: only the portal's owner reads or edits. Community portals and the site-wide Wiki do not use these levels.
ALTER TABLE iveki.portals
  ADD COLUMN wiki_access text NOT NULL DEFAULT 'locked' CHECK (wiki_access IN ('public', 'locked', 'hidden'));

-- An article's own level. Empty means it follows its wiki.
ALTER TABLE iveki.wiki_articles
  ADD COLUMN access text CHECK (access IN ('public', 'locked', 'hidden'));

CREATE TABLE iveki.portal_wiki_editors (
  portal_id uuid NOT NULL REFERENCES iveki.portals (id) ON DELETE CASCADE,
  account_id uuid NOT NULL REFERENCES iveki.accounts (id) ON DELETE CASCADE,
  added_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (portal_id, account_id)
);

-- A hidden article is private content, so every reader that asks for public content leaves it out.
-- The database keeps the two in step for articles that are written, imported or seeded.
CREATE FUNCTION iveki.sync_article_visibility() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE iveki.content c SET visibility = wanted.visibility
  FROM (
    SELECT CASE WHEN p.portal_type = 'creator-run' AND COALESCE(NEW.access, p.wiki_access) = 'hidden'
      THEN 'private' ELSE 'public' END AS visibility
    FROM iveki.portals p WHERE p.id = NEW.origin_portal_id
  ) wanted
  WHERE c.id = NEW.content_id AND c.visibility <> wanted.visibility;
  RETURN NULL;
END;
$$;

CREATE TRIGGER wiki_articles_visibility
AFTER INSERT OR UPDATE OF access, origin_portal_id ON iveki.wiki_articles
FOR EACH ROW WHEN (NEW.origin_portal_id IS NOT NULL)
EXECUTE FUNCTION iveki.sync_article_visibility();

CREATE FUNCTION iveki.sync_portal_article_visibility() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE iveki.content c SET visibility = wanted.visibility
  FROM (
    SELECT a.content_id, CASE WHEN NEW.portal_type = 'creator-run' AND COALESCE(a.access, NEW.wiki_access) = 'hidden'
      THEN 'private' ELSE 'public' END AS visibility
    FROM iveki.wiki_articles a WHERE a.origin_portal_id = NEW.id
  ) wanted
  WHERE c.id = wanted.content_id AND c.visibility <> wanted.visibility;
  RETURN NULL;
END;
$$;

CREATE TRIGGER portals_article_visibility
AFTER UPDATE OF wiki_access, portal_type ON iveki.portals
FOR EACH ROW WHEN (OLD.wiki_access IS DISTINCT FROM NEW.wiki_access OR OLD.portal_type IS DISTINCT FROM NEW.portal_type)
EXECUTE FUNCTION iveki.sync_portal_article_visibility();
