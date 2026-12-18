-- A Rabbit Hole fact is its own kind of content, not a post. Likes, replies, awards, notebooks and flags
-- reach it through its own content id, and it never appears wherever posts are listed, counted or shared.
ALTER TABLE iveki.rabbit_facts ADD COLUMN body text;
UPDATE iveki.rabbit_facts f SET body = p.body FROM iveki.posts p WHERE p.content_id = f.content_id;

-- Reposts and quotes of a fact were reposts of a post. They go with the post row.
DELETE FROM iveki.posts WHERE content_id IN (SELECT content_id FROM iveki.rabbit_facts);
UPDATE iveki.content SET kind = 'rabbit' WHERE id IN (SELECT content_id FROM iveki.rabbit_facts);

ALTER TABLE iveki.rabbit_facts
  ALTER COLUMN body SET NOT NULL,
  ADD CONSTRAINT rabbit_facts_body_length CHECK (char_length(btrim(body)) BETWEEN 1 AND 280),
  ADD COLUMN kind text GENERATED ALWAYS AS ('rabbit'::text) STORED,
  ADD CONSTRAINT rabbit_facts_content_kind_fk FOREIGN KEY (content_id, kind) REFERENCES iveki.content (id, kind) ON DELETE CASCADE;

-- Notebooks can collect a fact as itself.
ALTER TABLE iveki.notebook_items DROP CONSTRAINT notebook_items_item_type_check;
ALTER TABLE iveki.notebook_items ADD CONSTRAINT notebook_items_item_type_check
  CHECK (item_type IN ('wiki', 'post', 'topic', 'trivia', 'portal', 'rabbit', 'link', 'note'));
UPDATE iveki.notebook_items SET item_type = 'rabbit', target_url = '/rabbit-holes/' || target_id
  WHERE target_id IN (SELECT content_id FROM iveki.rabbit_facts);
