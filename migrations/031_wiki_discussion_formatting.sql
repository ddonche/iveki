ALTER TABLE iveki.posts
  ADD COLUMN rich_body jsonb,
  ADD COLUMN tags text[] NOT NULL DEFAULT '{}';
