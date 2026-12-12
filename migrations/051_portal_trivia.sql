ALTER TABLE iveki.portals ADD COLUMN trivia_enabled boolean NOT NULL DEFAULT true;
ALTER TABLE iveki.trivia_questions ADD COLUMN portal_id uuid REFERENCES iveki.portals (id) ON DELETE RESTRICT;
CREATE INDEX trivia_questions_portal_idx ON iveki.trivia_questions (portal_id) WHERE portal_id IS NOT NULL;

-- Move previously published portal quizzes without changing their content IDs,
-- so attempts, discussion replies, media, and civic rewards keep their references.
CREATE TEMP TABLE portal_trivia_migration ON COMMIT DROP AS
SELECT q.content_id, cat.portal_id, topic.citations, topic.tags
FROM iveki.trivia_questions q
JOIN iveki.forum_topics topic ON topic.content_id = q.content_id
JOIN iveki.forum_categories cat ON cat.id = topic.category_id;

UPDATE iveki.trivia_questions q SET portal_id = old.portal_id
FROM portal_trivia_migration old WHERE old.content_id = q.content_id;

DELETE FROM iveki.forum_topics topic
USING portal_trivia_migration old WHERE old.content_id = topic.content_id;

UPDATE iveki.content c SET kind = 'post'
FROM portal_trivia_migration old WHERE old.content_id = c.id;

INSERT INTO iveki.posts (content_id, designation, body, citations, tags)
SELECT q.content_id, 'post', q.prompt, old.citations, old.tags
FROM portal_trivia_migration old JOIN iveki.trivia_questions q USING (content_id);
