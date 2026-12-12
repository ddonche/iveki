ALTER TABLE iveki.forum_images
  DROP CONSTRAINT forum_images_mime_check,
  ADD CONSTRAINT forum_images_mime_check CHECK (mime IN ('image/png', 'image/jpeg', 'image/webp', 'image/gif'));
