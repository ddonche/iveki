ALTER TABLE iveki.portals
  ADD COLUMN image_id uuid UNIQUE,
  ADD COLUMN image_mime text,
  ADD CONSTRAINT portals_image_metadata CHECK (
    (image_id IS NULL AND image_mime IS NULL) OR
    (image_id IS NOT NULL AND image_mime IS NOT NULL AND image_mime IN ('image/png', 'image/jpeg', 'image/webp'))
  );
