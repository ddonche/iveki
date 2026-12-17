-- Per-quiz pass threshold, retake limits, retry cooldown, feedback mode, shuffle,
-- and server-side attempt tracking.

ALTER TABLE iveki.course_lessons
  ADD COLUMN IF NOT EXISTS quiz_pass_percent integer NOT NULL DEFAULT 80
    CHECK (quiz_pass_percent BETWEEN 0 AND 100),
  ADD COLUMN IF NOT EXISTS quiz_pass_count integer
    CHECK (quiz_pass_count IS NULL OR quiz_pass_count >= 0),
  ADD COLUMN IF NOT EXISTS quiz_max_attempts integer
    CHECK (quiz_max_attempts IS NULL OR quiz_max_attempts >= 1),
  ADD COLUMN IF NOT EXISTS quiz_retry_cooldown_minutes integer NOT NULL DEFAULT 0
    CHECK (quiz_retry_cooldown_minutes BETWEEN 0 AND 10080),
  ADD COLUMN IF NOT EXISTS quiz_feedback_mode text NOT NULL DEFAULT 'always'
    CHECK (quiz_feedback_mode IN ('always', 'on_pass', 'never')),
  ADD COLUMN IF NOT EXISTS quiz_shuffle_questions boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS iveki.course_quiz_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lesson_id uuid NOT NULL REFERENCES iveki.course_lessons (id) ON DELETE CASCADE,
  account_id uuid NOT NULL REFERENCES iveki.accounts (id) ON DELETE CASCADE,
  score integer NOT NULL CHECK (score >= 0),
  total integer NOT NULL CHECK (total >= 1),
  passed boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS course_quiz_attempts_lookup_idx
  ON iveki.course_quiz_attempts (lesson_id, account_id, created_at DESC);

-- Default official Iveki privilege calibration quizzes to 100% pass bar,
-- 10-minute retry cooldown after failed attempts, and feedback shown once passed.
UPDATE iveki.course_lessons
SET quiz_pass_percent = 100,
    quiz_retry_cooldown_minutes = 10,
    quiz_feedback_mode = 'on_pass'
WHERE privilege_tier_id IS NOT NULL;
