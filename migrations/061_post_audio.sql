CREATE TABLE iveki.audio_recordings (
  id uuid PRIMARY KEY,
  uploader_id uuid NOT NULL REFERENCES iveki.accounts (id),
  mime text NOT NULL CHECK (mime IN ('audio/webm', 'audio/mp4')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX audio_recordings_uploader_created ON iveki.audio_recordings (uploader_id, created_at);

ALTER TABLE iveki.post_media ADD COLUMN audio_id uuid UNIQUE REFERENCES iveki.audio_recordings (id);
