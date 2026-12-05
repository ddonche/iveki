ALTER TABLE iveki.forum_topics ADD COLUMN rich_body jsonb,
  ADD COLUMN tags text[] NOT NULL DEFAULT '{}' CHECK (cardinality(tags) <= 6);

ALTER TABLE iveki.replies ADD COLUMN rich_body jsonb;

CREATE TABLE iveki.forum_images (
  id uuid PRIMARY KEY,
  uploader_id uuid NOT NULL REFERENCES iveki.accounts (id),
  content_id uuid REFERENCES iveki.content (id),
  mime text NOT NULL CHECK (mime IN ('image/png', 'image/jpeg', 'image/webp')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX forum_images_content_idx ON iveki.forum_images (content_id);
CREATE INDEX forum_images_drafts_idx ON iveki.forum_images (uploader_id, created_at) WHERE content_id IS NULL;
