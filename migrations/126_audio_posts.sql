-- An audio post is a long post with an audio file attached. The shelf is the browse tab its author put it on.
ALTER TABLE iveki.blog_posts ADD COLUMN shelf text NOT NULL DEFAULT 'blog'
  CHECK (shelf IN ('blog', 'podcast', 'music', 'audiobook'));
ALTER TABLE iveki.blog_posts ADD COLUMN category_id uuid REFERENCES iveki.wiki_categories (id) ON DELETE SET NULL;
CREATE INDEX blog_posts_shelf_idx ON iveki.blog_posts (shelf, published_at DESC) WHERE published_at IS NOT NULL;
CREATE INDEX blog_posts_category_idx ON iveki.blog_posts (category_id) WHERE category_id IS NOT NULL;

-- A podcast show, an album or an audiobook: a named list of posts that belongs to a member or a portal, like the posts in it.
CREATE TABLE iveki.series (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  scope_id uuid NOT NULL,
  shelf text NOT NULL CHECK (shelf IN ('podcast', 'music', 'audiobook')),
  title text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 150),
  slug text NOT NULL CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (scope_id, slug)
);
CREATE UNIQUE INDEX series_scope_title_idx ON iveki.series (scope_id, shelf, lower(title));

CREATE TABLE iveki.series_posts (
  content_id uuid PRIMARY KEY REFERENCES iveki.blog_posts (content_id) ON DELETE CASCADE,
  series_id uuid NOT NULL REFERENCES iveki.series (id) ON DELETE CASCADE,
  position int NOT NULL
);
CREATE INDEX series_posts_order_idx ON iveki.series_posts (series_id, position);

-- The file size lets playback send only the part being played, and podcast feeds must state it.
ALTER TABLE iveki.media_recordings ADD COLUMN byte_size bigint CHECK (byte_size > 0);

-- Migration 084 raised the longest recording to four hours, but the 65-second check from 063 has a generated name it did not match,
-- so every longer upload was still refused. Find that check by what it says and drop it.
DO $$
DECLARE old text;
BEGIN
  FOR old IN SELECT conname FROM pg_constraint
    WHERE conrelid = 'iveki.media_recordings'::regclass AND contype = 'c' AND pg_get_constraintdef(oid) LIKE '%65000%'
  LOOP
    EXECUTE format('ALTER TABLE iveki.media_recordings DROP CONSTRAINT %I', old);
  END LOOP;
END $$;
