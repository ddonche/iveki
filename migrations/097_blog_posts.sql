-- Long posts: a titled, rich-text post a member or a portal publishes. Replies reuse the discussion engine.
-- Drafts and withdrawn posts use the shared content publication state.
CREATE TABLE iveki.blog_posts (
  content_id uuid PRIMARY KEY,
  kind text GENERATED ALWAYS AS ('blog'::text) STORED,
  portal_id uuid REFERENCES iveki.portals (id) ON DELETE CASCADE,
  title text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 150),
  summary text NOT NULL DEFAULT '' CHECK (char_length(summary) <= 280),
  body text NOT NULL DEFAULT '',
  rich_body jsonb,
  cover_image_id uuid REFERENCES iveki.forum_images (id) ON DELETE SET NULL,
  published_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (content_id, kind) REFERENCES iveki.content (id, kind) ON DELETE CASCADE
);

CREATE INDEX blog_posts_portal_idx ON iveki.blog_posts (portal_id, published_at DESC) WHERE portal_id IS NOT NULL;
CREATE INDEX blog_posts_published_idx ON iveki.blog_posts (published_at DESC, content_id DESC) WHERE published_at IS NOT NULL;

INSERT INTO iveki.permissions (action, admits_members) VALUES
  ('blog.create', true), ('blog.edit', true), ('blog.delete', true);
