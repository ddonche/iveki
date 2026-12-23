-- Notebook folders are addressed by a slug from their title, unique within the notebook: ?folder=<slug>.
ALTER TABLE iveki.notebook_folders ADD COLUMN slug text CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$');

CREATE FUNCTION iveki.next_folder_slug(folder_id uuid, notebook uuid, source text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE base text; candidate text; n integer := 1;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('folder-slug:' || notebook::text, 0));
  base := iveki.slug_base(source, 'folder');
  candidate := base;
  WHILE EXISTS (SELECT 1 FROM iveki.notebook_folders f WHERE f.notebook_id = notebook AND f.slug = candidate AND f.id <> folder_id) LOOP
    n := n + 1;
    candidate := left(base, 56) || '-' || n;
  END LOOP;
  RETURN candidate;
END $$;

CREATE FUNCTION iveki.assign_folder_slug() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.slug IS NULL THEN NEW.slug := iveki.next_folder_slug(NEW.id, NEW.notebook_id, NEW.title); END IF;
  RETURN NEW;
END $$;

UPDATE iveki.notebook_folders SET slug = iveki.next_folder_slug(id, notebook_id, title) WHERE slug IS NULL;

ALTER TABLE iveki.notebook_folders ALTER COLUMN slug SET NOT NULL;
CREATE UNIQUE INDEX notebook_folders_slug ON iveki.notebook_folders (notebook_id, slug);
CREATE TRIGGER notebook_folders_assign_slug BEFORE INSERT ON iveki.notebook_folders FOR EACH ROW EXECUTE FUNCTION iveki.assign_folder_slug();
