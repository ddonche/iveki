-- Rabbit Hole explorer: a category per hole, an optional image per fact, and what each member has explored.
ALTER TABLE iveki.rabbit_holes
  ADD COLUMN category text NOT NULL DEFAULT 'other'
    CHECK (category IN ('space', 'nature', 'history', 'science', 'earth', 'technology', 'other'));
CREATE INDEX rabbit_holes_category ON iveki.rabbit_holes (category);

ALTER TABLE iveki.rabbit_facts
  ADD COLUMN image_id uuid REFERENCES iveki.forum_images (id) ON DELETE SET NULL,
  ADD COLUMN image_alt text NOT NULL DEFAULT '' CHECK (char_length(image_alt) <= 300);

CREATE TABLE iveki.rabbit_progress (
  account_id uuid NOT NULL REFERENCES iveki.accounts (id) ON DELETE CASCADE,
  fact_id uuid NOT NULL REFERENCES iveki.rabbit_facts (content_id) ON DELETE CASCADE,
  hole_id uuid NOT NULL REFERENCES iveki.rabbit_holes (content_id) ON DELETE CASCADE,
  visited_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (account_id, fact_id)
);
CREATE INDEX rabbit_progress_resume ON iveki.rabbit_progress (account_id, hole_id, visited_at DESC);
