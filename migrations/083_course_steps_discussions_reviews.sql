-- Course slideshow step kinds (reading, video, audio, quiz), lesson discussion content_id
-- links (for shared Replies, Flagging, Likes, Notebooks), and Course Reviews.

ALTER TABLE iveki.course_lessons
  ADD COLUMN IF NOT EXISTS step_kind text NOT NULL DEFAULT 'reading'
    CHECK (step_kind IN ('reading', 'video', 'audio', 'quiz')),
  ADD COLUMN IF NOT EXISTS audio_url text NOT NULL DEFAULT ''
    CHECK (char_length(audio_url) <= 500),
  ADD COLUMN IF NOT EXISTS content_id uuid UNIQUE REFERENCES iveki.content (id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS course_lessons_content_idx
  ON iveki.course_lessons (content_id) WHERE content_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS iveki.course_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  course_id uuid NOT NULL REFERENCES iveki.courses (id) ON DELETE CASCADE,
  account_id uuid NOT NULL REFERENCES iveki.accounts (id) ON DELETE CASCADE,
  rating smallint NOT NULL CHECK (rating BETWEEN 1 AND 5),
  body text NOT NULL DEFAULT '' CHECK (char_length(body) <= 2000),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (course_id, account_id)
);

CREATE INDEX IF NOT EXISTS course_reviews_course_idx
  ON iveki.course_reviews (course_id, updated_at DESC);
