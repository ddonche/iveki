-- What a piece of content is made of (text, audio, video, code, image). Kept in its own table so the shared content table is untouched.
CREATE TABLE iveki.content_media_mix (
  content_id uuid PRIMARY KEY REFERENCES iveki.content (id) ON DELETE CASCADE,
  mix text[] NOT NULL DEFAULT '{}' CHECK (mix <@ ARRAY['text', 'audio', 'video', 'code', 'image']::text[])
);
CREATE INDEX content_media_mix_mix ON iveki.content_media_mix USING gin (mix);

INSERT INTO iveki.content_media_mix (content_id, mix)
SELECT b.content_id, array_remove(ARRAY[
  CASE WHEN btrim(b.body) <> '' THEN 'text' END,
  CASE WHEN jsonb_path_exists(b.rich_body, '$.**?(@.type == "codeBlock")') THEN 'code' END,
  CASE WHEN b.cover_image_id IS NOT NULL OR jsonb_path_exists(b.rich_body, '$.**?(@.type == "image")')
    OR jsonb_array_length(COALESCE(pm.images, '[]'::jsonb)) > 0 THEN 'image' END,
  CASE WHEN split_part(r.mime, '/', 1) = 'audio' THEN 'audio' END,
  CASE WHEN split_part(r.mime, '/', 1) = 'video' THEN 'video' END
], NULL)
FROM iveki.blog_posts b
LEFT JOIN iveki.post_media pm ON pm.content_id = b.content_id
LEFT JOIN iveki.media_recordings r ON r.id = pm.recording_id
ON CONFLICT DO NOTHING;
