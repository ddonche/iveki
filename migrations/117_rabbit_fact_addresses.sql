-- Rabbit Hole facts are addressed by a slug from their words, unique across the site: /rabbit-holes/<slug>.
ALTER TABLE iveki.rabbit_facts ADD COLUMN slug text CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$');

CREATE FUNCTION iveki.next_rabbit_slug(fact_id uuid, source text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE base text; candidate text; n integer := 1;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('rabbit-slug', 0));
  base := iveki.slug_base(source, 'fact');
  IF base IN ('new') THEN base := 'fact-' || base; END IF;
  candidate := base;
  WHILE EXISTS (SELECT 1 FROM iveki.rabbit_facts f WHERE f.slug = candidate AND f.content_id <> fact_id) LOOP
    n := n + 1;
    candidate := left(base, 56) || '-' || n;
  END LOOP;
  RETURN candidate;
END $$;

CREATE FUNCTION iveki.assign_rabbit_slug() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.slug IS NULL THEN NEW.slug := iveki.next_rabbit_slug(NEW.content_id, NEW.body); END IF;
  RETURN NEW;
END $$;

-- Looked up on every candidate while the existing rows are numbered.
CREATE INDEX rabbit_facts_slug_lookup ON iveki.rabbit_facts (slug);

DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT f.content_id, f.body FROM iveki.rabbit_facts f JOIN iveki.content c ON c.id = f.content_id
           WHERE f.slug IS NULL ORDER BY c.created_at, f.content_id LOOP
    UPDATE iveki.rabbit_facts SET slug = iveki.next_rabbit_slug(r.content_id, r.body) WHERE content_id = r.content_id;
  END LOOP;
END $$;

ALTER TABLE iveki.rabbit_facts ALTER COLUMN slug SET NOT NULL;
CREATE UNIQUE INDEX rabbit_facts_slug ON iveki.rabbit_facts (slug);
DROP INDEX iveki.rabbit_facts_slug_lookup;
CREATE TRIGGER rabbit_facts_assign_slug BEFORE INSERT ON iveki.rabbit_facts FOR EACH ROW EXECUTE FUNCTION iveki.assign_rabbit_slug();
