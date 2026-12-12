-- Content IDs are random UUIDs. Walking them from a random start gives each
-- round an indexed order independent of the time a question was published.
CREATE INDEX trivia_questions_portal_play ON iveki.trivia_questions (portal_id, content_id);

CREATE TABLE iveki.trivia_play_tags (
  tag text NOT NULL,
  content_id uuid NOT NULL REFERENCES iveki.trivia_questions (content_id) ON DELETE CASCADE,
  portal_id uuid,
  PRIMARY KEY (tag, content_id)
);

CREATE INDEX trivia_play_tags_portal ON iveki.trivia_play_tags (tag, portal_id, content_id);
CREATE INDEX trivia_play_tags_question ON iveki.trivia_play_tags (content_id);

INSERT INTO iveki.trivia_play_tags (tag, content_id, portal_id)
SELECT DISTINCT tag, q.content_id, q.portal_id
FROM iveki.trivia_questions q JOIN iveki.posts p USING (content_id)
CROSS JOIN LATERAL unnest(p.tags) AS tags(tag);

CREATE FUNCTION iveki.refresh_trivia_play_tags() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  DELETE FROM iveki.trivia_play_tags WHERE content_id = NEW.content_id;
  INSERT INTO iveki.trivia_play_tags (tag, content_id, portal_id)
  SELECT DISTINCT tag, q.content_id, q.portal_id
  FROM iveki.trivia_questions q JOIN iveki.posts p USING (content_id)
  CROSS JOIN LATERAL unnest(p.tags) AS tags(tag)
  WHERE q.content_id = NEW.content_id;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trivia_question_play_tags
AFTER INSERT OR UPDATE OF portal_id ON iveki.trivia_questions
FOR EACH ROW EXECUTE FUNCTION iveki.refresh_trivia_play_tags();

CREATE TRIGGER trivia_post_play_tags
AFTER UPDATE OF tags ON iveki.posts
FOR EACH ROW WHEN (OLD.tags IS DISTINCT FROM NEW.tags)
EXECUTE FUNCTION iveki.refresh_trivia_play_tags();
