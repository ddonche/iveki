-- Readable addresses for social posts, forum topics and replies:
--   /u/<member>/post/<slug>                       (slug from the title or the first words; unique per member)
--   /p/<portal>/forum/<category>/topic/<slug>     (slug from the title; unique per portal)
--   .../reply/<number>                            (a reply's position in its discussion)
-- The old /post/<id> style addresses keep working and redirect.

CREATE FUNCTION iveki.slug_base(source text, fallback text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT COALESCE(NULLIF(trim(BOTH '-' FROM left(trim(BOTH '-' FROM regexp_replace(lower(left(COALESCE(source, ''), 300)), '[^a-z0-9]+', '-', 'g')), 60)), ''), fallback)
$$;

ALTER TABLE iveki.posts ADD COLUMN slug text CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$');
ALTER TABLE iveki.forum_topics ADD COLUMN slug text CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$');
ALTER TABLE iveki.replies ADD COLUMN number integer CHECK (number > 0);

CREATE FUNCTION iveki.next_post_slug(post_id uuid, source text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE author uuid; base text; candidate text; n integer := 1;
BEGIN
  SELECT author_id INTO author FROM iveki.content WHERE id = post_id;
  PERFORM pg_advisory_xact_lock(hashtextextended('post-slug:' || author::text, 0));
  base := iveki.slug_base(source, 'post');
  candidate := base;
  WHILE EXISTS (SELECT 1 FROM iveki.posts p JOIN iveki.content c ON c.id = p.content_id
                WHERE c.author_id = author AND p.slug = candidate AND p.content_id <> post_id) LOOP
    n := n + 1;
    candidate := left(base, 56) || '-' || n;
  END LOOP;
  RETURN candidate;
END $$;

CREATE FUNCTION iveki.next_topic_slug(topic_id uuid, category uuid, source text) RETURNS text LANGUAGE plpgsql AS $$
DECLARE portal uuid; base text; candidate text; n integer := 1;
BEGIN
  SELECT portal_id INTO portal FROM iveki.forum_categories WHERE id = category;
  PERFORM pg_advisory_xact_lock(hashtextextended('topic-slug:' || portal::text, 0));
  base := iveki.slug_base(source, 'topic');
  candidate := base;
  WHILE EXISTS (SELECT 1 FROM iveki.forum_topics t JOIN iveki.forum_categories c ON c.id = t.category_id
                WHERE c.portal_id = portal AND t.slug = candidate AND t.content_id <> topic_id) LOOP
    n := n + 1;
    candidate := left(base, 56) || '-' || n;
  END LOOP;
  RETURN candidate;
END $$;

CREATE FUNCTION iveki.assign_post_slug() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.slug IS NULL THEN NEW.slug := iveki.next_post_slug(NEW.content_id, COALESCE(NULLIF(btrim(NEW.title), ''), NEW.body)); END IF;
  RETURN NEW;
END $$;

CREATE FUNCTION iveki.assign_topic_slug() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.slug IS NULL THEN NEW.slug := iveki.next_topic_slug(NEW.content_id, NEW.category_id, NEW.title); END IF;
  RETURN NEW;
END $$;

CREATE FUNCTION iveki.assign_reply_number() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.number IS NULL THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('reply-number:' || NEW.discussion_id::text, 0));
    SELECT COALESCE(max(number), 0) + 1 INTO NEW.number FROM iveki.replies WHERE discussion_id = NEW.discussion_id;
  END IF;
  RETURN NEW;
END $$;

-- Existing rows, oldest first so the earliest keeps the plain slug.
DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT p.content_id, COALESCE(NULLIF(btrim(p.title), ''), p.body) AS source
           FROM iveki.posts p JOIN iveki.content c ON c.id = p.content_id
           WHERE p.slug IS NULL ORDER BY c.created_at, p.content_id LOOP
    UPDATE iveki.posts SET slug = iveki.next_post_slug(r.content_id, r.source) WHERE content_id = r.content_id;
  END LOOP;
  FOR r IN SELECT t.content_id, t.category_id, t.title
           FROM iveki.forum_topics t JOIN iveki.content c ON c.id = t.content_id
           WHERE t.slug IS NULL ORDER BY c.created_at, t.content_id LOOP
    UPDATE iveki.forum_topics SET slug = iveki.next_topic_slug(r.content_id, r.category_id, r.title) WHERE content_id = r.content_id;
  END LOOP;
END $$;

UPDATE iveki.replies r SET number = n.rn
FROM (SELECT x.content_id, row_number() OVER (PARTITION BY x.discussion_id ORDER BY c.created_at, x.content_id) AS rn
      FROM iveki.replies x JOIN iveki.content c ON c.id = x.content_id) n
WHERE r.content_id = n.content_id;

ALTER TABLE iveki.posts ALTER COLUMN slug SET NOT NULL;
ALTER TABLE iveki.forum_topics ALTER COLUMN slug SET NOT NULL;
ALTER TABLE iveki.replies ALTER COLUMN number SET NOT NULL;
CREATE UNIQUE INDEX replies_discussion_number ON iveki.replies (discussion_id, number);
CREATE INDEX posts_slug ON iveki.posts (slug);
CREATE INDEX forum_topics_slug ON iveki.forum_topics (slug);

CREATE TRIGGER posts_assign_slug BEFORE INSERT ON iveki.posts FOR EACH ROW EXECUTE FUNCTION iveki.assign_post_slug();
CREATE TRIGGER forum_topics_assign_slug BEFORE INSERT ON iveki.forum_topics FOR EACH ROW EXECUTE FUNCTION iveki.assign_topic_slug();
CREATE TRIGGER replies_assign_number BEFORE INSERT ON iveki.replies FOR EACH ROW EXECUTE FUNCTION iveki.assign_reply_number();
