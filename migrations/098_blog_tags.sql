-- Long posts carry up to six tags, stored the same way forum topics store theirs.
ALTER TABLE iveki.blog_posts ADD COLUMN tags text[] NOT NULL DEFAULT '{}';
CREATE INDEX blog_posts_tags_idx ON iveki.blog_posts USING gin (tags);
