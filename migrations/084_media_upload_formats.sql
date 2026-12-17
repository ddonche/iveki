-- Expand media_recordings to support uploaded audio (MP3, M4A/MP4, OGG, WAV, WebM)
-- and uploaded video (MP4, WebM, MOV) up to 4 hours with duration tracking on both.

ALTER TABLE iveki.media_recordings DROP CONSTRAINT IF EXISTS media_recordings_mime_check;
ALTER TABLE iveki.media_recordings ADD CONSTRAINT media_recordings_mime_check
  CHECK (mime IN (
    'audio/webm', 'audio/mp4', 'audio/mpeg', 'audio/ogg', 'audio/wav',
    'video/webm', 'video/mp4', 'video/quicktime'
  ));

ALTER TABLE iveki.media_recordings DROP CONSTRAINT IF EXISTS media_recordings_audio_duration_ms_check;
ALTER TABLE iveki.media_recordings ADD CONSTRAINT media_recordings_audio_duration_ms_check
  CHECK (audio_duration_ms IS NULL OR (audio_duration_ms BETWEEN 1 AND 14400000));
