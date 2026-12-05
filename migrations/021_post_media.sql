CREATE TABLE iveki.post_media (
  content_id uuid PRIMARY KEY REFERENCES iveki.content (id) ON DELETE CASCADE,
  images jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(images) = 'array' AND jsonb_array_length(images) <= 4),
  captionless boolean NOT NULL DEFAULT false,
  hide_preview boolean NOT NULL DEFAULT false
);
