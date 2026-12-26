-- A video post is a long post with a video file attached.
ALTER TABLE iveki.blog_posts DROP CONSTRAINT blog_posts_shelf_check;
ALTER TABLE iveki.blog_posts ADD CONSTRAINT blog_posts_shelf_check CHECK (shelf IN ('blog', 'podcast', 'music', 'audiobook', 'video'));

-- A video we store and convert ourselves. The recording row stays the thing posts attach; this row holds what happens to its file.
-- renditions lists each size made from it: name, width, height, bandwidth and its parts with their lengths.
CREATE TABLE iveki.videos (
  recording_id uuid PRIMARY KEY REFERENCES iveki.media_recordings (id) ON DELETE CASCADE,
  state text NOT NULL DEFAULT 'uploading' CHECK (state IN ('uploading', 'waiting', 'processing', 'ready', 'failed')),
  upload_id text,
  part_size int NOT NULL CHECK (part_size > 0),
  progress smallint NOT NULL DEFAULT 0 CHECK (progress BETWEEN 0 AND 100),
  renditions jsonb NOT NULL DEFAULT '[]',
  attempts int NOT NULL DEFAULT 0,
  leased_until timestamptz,
  failure text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX videos_queue_idx ON iveki.videos (created_at) WHERE state IN ('waiting', 'processing');

-- When a video's row goes, for any reason, its files still have to be removed from storage. This remembers them until they are.
CREATE TABLE iveki.video_removals (
  recording_id uuid PRIMARY KEY,
  upload_id text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE FUNCTION iveki.remember_video_removal() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO iveki.video_removals (recording_id, upload_id) VALUES (OLD.recording_id, OLD.upload_id) ON CONFLICT DO NOTHING;
  RETURN OLD;
END $$;
CREATE TRIGGER videos_remember_removal AFTER DELETE ON iveki.videos FOR EACH ROW EXECUTE FUNCTION iveki.remember_video_removal();
