ALTER TABLE iveki.portals
  ADD COLUMN banner_id uuid UNIQUE,
  ADD COLUMN banner_mime text,
  ADD CONSTRAINT portals_banner_metadata CHECK (
    (banner_id IS NULL AND banner_mime IS NULL) OR
    (banner_id IS NOT NULL AND banner_mime IS NOT NULL AND banner_mime IN ('image/png', 'image/jpeg', 'image/webp'))
  );
