-- Trivia questions and Rabbit Holes use the site-wide categories (the main Wiki subjects that the official topic portals mirror)
-- instead of their own lists.
ALTER TABLE iveki.trivia_questions
  ADD COLUMN category_id uuid REFERENCES iveki.wiki_categories (id) ON DELETE SET NULL;

UPDATE iveki.trivia_questions q SET category_id = cat.id
FROM iveki.portals portal
JOIN iveki.wiki_categories cat ON cat.slug = portal.official_category_slug
  AND cat.parent_id IS NULL AND cat.scope_id = '00000000-0000-0000-0000-000000000000'
WHERE portal.id = q.portal_id;

DROP INDEX IF EXISTS iveki.trivia_questions_category;
ALTER TABLE iveki.trivia_questions DROP COLUMN category;
CREATE INDEX trivia_questions_category_id ON iveki.trivia_questions (category_id, content_id) WHERE category_id IS NOT NULL;

DROP INDEX IF EXISTS iveki.rabbit_holes_category;
ALTER TABLE iveki.rabbit_holes
  DROP COLUMN category,
  ADD COLUMN category_id uuid REFERENCES iveki.wiki_categories (id) ON DELETE SET NULL;
CREATE INDEX rabbit_holes_category_id ON iveki.rabbit_holes (category_id) WHERE category_id IS NOT NULL;
