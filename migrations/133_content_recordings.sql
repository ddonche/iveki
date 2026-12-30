-- Recordings placed inside a post's writing. A post can hold several, while iveki.post_media keeps the one file a podcast episode, song,
-- chapter or video is made of.
CREATE TABLE iveki.content_recordings (
  recording_id uuid PRIMARY KEY REFERENCES iveki.media_recordings (id) ON DELETE CASCADE,
  content_id uuid NOT NULL REFERENCES iveki.content (id) ON DELETE CASCADE
);
CREATE INDEX content_recordings_content_idx ON iveki.content_recordings (content_id);
