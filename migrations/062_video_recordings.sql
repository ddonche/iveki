ALTER TABLE iveki.audio_recordings RENAME TO media_recordings;
ALTER INDEX iveki.audio_recordings_uploader_created RENAME TO media_recordings_uploader_created;
ALTER TABLE iveki.media_recordings DROP CONSTRAINT audio_recordings_mime_check;
ALTER TABLE iveki.media_recordings ADD CONSTRAINT media_recordings_mime_check
  CHECK (mime IN ('audio/webm', 'audio/mp4', 'video/webm', 'video/mp4'));
ALTER TABLE iveki.media_recordings ADD COLUMN poster_id uuid UNIQUE;
ALTER TABLE iveki.post_media RENAME COLUMN audio_id TO recording_id;
