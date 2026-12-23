-- Trivia questions are addressed by a slug from their prompt, unique across the site: /trivia/<slug> and /p/<portal>/trivia/<slug>.
ALTER TABLE iveki.trivia_questions ADD COLUMN slug text CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$');

CREATE FUNCTION iveki.next_trivia_slug(question_id uuid, source text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE base text; candidate text; n integer := 1;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('trivia-slug', 0));
  base := iveki.slug_base(source, 'question');
  IF base IN ('new', 'mine', 'seed') THEN base := 'question-' || base; END IF;
  candidate := base;
  WHILE EXISTS (SELECT 1 FROM iveki.trivia_questions q WHERE q.slug = candidate AND q.content_id <> question_id) LOOP
    n := n + 1;
    candidate := left(base, 56) || '-' || n;
  END LOOP;
  RETURN candidate;
END $$;

CREATE FUNCTION iveki.assign_trivia_slug() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.slug IS NULL THEN NEW.slug := iveki.next_trivia_slug(NEW.content_id, NEW.prompt); END IF;
  RETURN NEW;
END $$;

-- Looked up on every candidate while the existing rows are numbered.
CREATE INDEX trivia_questions_slug_lookup ON iveki.trivia_questions (slug);

DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT q.content_id, q.prompt FROM iveki.trivia_questions q JOIN iveki.content c ON c.id = q.content_id
           WHERE q.slug IS NULL ORDER BY c.created_at, q.content_id LOOP
    UPDATE iveki.trivia_questions SET slug = iveki.next_trivia_slug(r.content_id, r.prompt) WHERE content_id = r.content_id;
  END LOOP;
END $$;

ALTER TABLE iveki.trivia_questions ALTER COLUMN slug SET NOT NULL;
CREATE UNIQUE INDEX trivia_questions_slug ON iveki.trivia_questions (slug);
DROP INDEX iveki.trivia_questions_slug_lookup;
CREATE TRIGGER trivia_questions_assign_slug BEFORE INSERT ON iveki.trivia_questions FOR EACH ROW EXECUTE FUNCTION iveki.assign_trivia_slug();
