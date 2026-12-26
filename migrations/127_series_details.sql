-- A podcast, album or audiobook is made on purpose, with its own cover and description. Ones already started by name carry over.
ALTER TABLE iveki.series ADD COLUMN description text NOT NULL DEFAULT '' CHECK (char_length(description) <= 2000);
ALTER TABLE iveki.series ADD COLUMN cover_image_id uuid REFERENCES iveki.forum_images (id) ON DELETE SET NULL;
CREATE INDEX series_cover_idx ON iveki.series (cover_image_id) WHERE cover_image_id IS NOT NULL;
