ALTER TABLE iveki.media_recordings
  ADD COLUMN audio_peaks text CHECK (audio_peaks IS NULL OR (audio_peaks ~ '^[a-f0-9]{96}$' AND mime LIKE 'audio/%')),
  ADD COLUMN audio_duration_ms integer CHECK (audio_duration_ms IS NULL OR (audio_duration_ms BETWEEN 1 AND 65000 AND mime LIKE 'audio/%'));
