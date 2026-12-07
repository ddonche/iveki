ALTER TABLE iveki.posts
  ADD COLUMN IF NOT EXISTS citations jsonb NOT NULL DEFAULT '{"style":"numbered","sources":[]}'::jsonb;

ALTER TABLE iveki.forum_topics
  ADD COLUMN IF NOT EXISTS citations jsonb NOT NULL DEFAULT '{"style":"numbered","sources":[]}'::jsonb;

ALTER TABLE iveki.replies
  ADD COLUMN IF NOT EXISTS citations jsonb NOT NULL DEFAULT '{"style":"numbered","sources":[]}'::jsonb;
