ALTER TABLE iveki.trivia_questions ADD COLUMN video_url text
  CHECK (video_url IS NULL OR (video_id IS NULL AND video_url LIKE 'https://%' AND length(video_url) <= 2048));
