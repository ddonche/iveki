ALTER TABLE iveki.notebooks
  ADD COLUMN IF NOT EXISTS cover_image_id uuid REFERENCES iveki.forum_images (id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS notebooks_cover_image_idx
  ON iveki.notebooks (cover_image_id)
  WHERE cover_image_id IS NOT NULL;
