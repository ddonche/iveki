// What a piece of content is made of. A blog post can be text, code and a video at once, so this is a set, not a type.
export const mediaKinds = ['text', 'audio', 'video', 'code', 'image']
export const mediaKind = value => mediaKinds.includes(value) ? value : null

// The same rules as the backfill in migration 125. Call this inside the transaction that saves the content.
export async function recordBlogMediaMix(client, contentId) {
  await client.query(`INSERT INTO iveki.content_media_mix (content_id, mix)
    SELECT b.content_id, array_remove(ARRAY[
      CASE WHEN btrim(b.body) <> '' THEN 'text' END,
      CASE WHEN jsonb_path_exists(b.rich_body, '$.**?(@.type == "codeBlock")') THEN 'code' END,
      CASE WHEN b.cover_image_id IS NOT NULL OR jsonb_path_exists(b.rich_body, '$.**?(@.type == "image")')
        OR jsonb_array_length(COALESCE(pm.images, '[]'::jsonb)) > 0 THEN 'image' END,
      CASE WHEN 'audio' = ANY(played.kinds) THEN 'audio' END,
      CASE WHEN 'video' = ANY(played.kinds) THEN 'video' END
    ], NULL)
    FROM iveki.blog_posts b
    LEFT JOIN iveki.post_media pm ON pm.content_id = b.content_id
    LEFT JOIN LATERAL (SELECT array_agg(split_part(r.mime, '/', 1)) AS kinds FROM iveki.media_recordings r
      WHERE r.id = pm.recording_id OR r.id IN (SELECT recording_id FROM iveki.content_recordings WHERE content_id = b.content_id)) played ON true
    WHERE b.content_id = $1
    ON CONFLICT (content_id) DO UPDATE SET mix = EXCLUDED.mix`, [contentId])
}
