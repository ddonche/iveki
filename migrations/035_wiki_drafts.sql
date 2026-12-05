CREATE TABLE iveki.wiki_drafts (
  id uuid PRIMARY KEY,
  owner_id uuid NOT NULL REFERENCES iveki.accounts (id) ON DELETE CASCADE,
  article_id uuid REFERENCES iveki.wiki_articles (content_id) ON DELETE CASCADE,
  portal_id uuid REFERENCES iveki.portals (id) ON DELETE SET NULL,
  fields jsonb NOT NULL CHECK (jsonb_typeof(fields) = 'object'),
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX wiki_drafts_owner_updated ON iveki.wiki_drafts (owner_id, updated_at DESC, id DESC);

CREATE TABLE iveki.wiki_draft_images (
  draft_id uuid NOT NULL REFERENCES iveki.wiki_drafts (id) ON DELETE CASCADE,
  image_id uuid NOT NULL REFERENCES iveki.forum_images (id),
  PRIMARY KEY (draft_id, image_id)
);

CREATE INDEX wiki_draft_images_image ON iveki.wiki_draft_images (image_id);
