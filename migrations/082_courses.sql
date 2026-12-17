-- Online Courses: drafts, publishing, modules, lessons, quizzes, progress tracking,
-- and reputation-gated lessons for the official Iveki Privileges & Civic Duty course.

CREATE TABLE IF NOT EXISTS iveki.courses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid REFERENCES iveki.accounts (id) ON DELETE CASCADE,
  portal_id uuid REFERENCES iveki.portals (id) ON DELETE SET NULL,
  slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$' AND char_length(slug) BETWEEN 2 AND 80),
  title text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 2 AND 140),
  subtitle text NOT NULL DEFAULT '' CHECK (char_length(subtitle) <= 240),
  description text NOT NULL DEFAULT '' CHECK (char_length(description) <= 2000),
  cover_image_id uuid REFERENCES iveki.forum_images (id) ON DELETE SET NULL,
  accent text NOT NULL DEFAULT 'indigo' CHECK (char_length(accent) BETWEEN 1 AND 32),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published')),
  visibility text NOT NULL DEFAULT 'public' CHECK (visibility IN ('public', 'unlisted')),
  course_kind text NOT NULL DEFAULT 'standard' CHECK (course_kind IN ('standard', 'privilege_track')),
  is_official boolean NOT NULL DEFAULT false,
  price_cents integer NOT NULL DEFAULT 0 CHECK (price_cents >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  published_at timestamptz
);

CREATE INDEX IF NOT EXISTS courses_published_idx
  ON iveki.courses (status, visibility, is_official DESC, updated_at DESC);
CREATE INDEX IF NOT EXISTS courses_owner_idx
  ON iveki.courses (owner_id, updated_at DESC) WHERE owner_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS courses_portal_idx
  ON iveki.courses (portal_id, updated_at DESC) WHERE portal_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS iveki.course_modules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  course_id uuid NOT NULL REFERENCES iveki.courses (id) ON DELETE CASCADE,
  title text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 120),
  description text NOT NULL DEFAULT '' CHECK (char_length(description) <= 500),
  position integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS course_modules_course_idx
  ON iveki.course_modules (course_id, position ASC, created_at ASC);

CREATE TABLE IF NOT EXISTS iveki.course_lessons (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  course_id uuid NOT NULL REFERENCES iveki.courses (id) ON DELETE CASCADE,
  module_id uuid NOT NULL REFERENCES iveki.course_modules (id) ON DELETE CASCADE,
  slug text NOT NULL CHECK (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$' AND char_length(slug) BETWEEN 1 AND 80),
  title text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 140),
  summary text NOT NULL DEFAULT '' CHECK (char_length(summary) <= 400),
  body text NOT NULL DEFAULT '' CHECK (char_length(body) <= 50000),
  rich_body jsonb,
  video_url text NOT NULL DEFAULT '' CHECK (char_length(video_url) <= 500),
  position integer NOT NULL DEFAULT 0,
  unlock_reputation integer CHECK (unlock_reputation IS NULL OR unlock_reputation >= 0),
  privilege_tier_id text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (course_id, slug)
);

CREATE INDEX IF NOT EXISTS course_lessons_module_idx
  ON iveki.course_lessons (module_id, position ASC, created_at ASC);
CREATE INDEX IF NOT EXISTS course_lessons_privilege_idx
  ON iveki.course_lessons (privilege_tier_id) WHERE privilege_tier_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS iveki.course_quiz_questions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lesson_id uuid NOT NULL REFERENCES iveki.course_lessons (id) ON DELETE CASCADE,
  prompt text NOT NULL CHECK (char_length(btrim(prompt)) BETWEEN 5 AND 1000),
  options jsonb NOT NULL CHECK (jsonb_typeof(options) = 'array' AND jsonb_array_length(options) BETWEEN 2 AND 6),
  correct_index integer NOT NULL CHECK (correct_index >= 0 AND correct_index <= 5),
  explanation text NOT NULL DEFAULT '' CHECK (char_length(explanation) <= 1000),
  position integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS course_quiz_questions_lesson_idx
  ON iveki.course_quiz_questions (lesson_id, position ASC, created_at ASC);

CREATE TABLE IF NOT EXISTS iveki.course_enrollments (
  course_id uuid NOT NULL REFERENCES iveki.courses (id) ON DELETE CASCADE,
  account_id uuid NOT NULL REFERENCES iveki.accounts (id) ON DELETE CASCADE,
  enrolled_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  PRIMARY KEY (course_id, account_id)
);

CREATE INDEX IF NOT EXISTS course_enrollments_account_idx
  ON iveki.course_enrollments (account_id, enrolled_at DESC);

CREATE TABLE IF NOT EXISTS iveki.course_lesson_progress (
  lesson_id uuid NOT NULL REFERENCES iveki.course_lessons (id) ON DELETE CASCADE,
  account_id uuid NOT NULL REFERENCES iveki.accounts (id) ON DELETE CASCADE,
  completed_at timestamptz NOT NULL DEFAULT now(),
  quiz_score integer,
  quiz_total integer,
  PRIMARY KEY (lesson_id, account_id)
);

CREATE INDEX IF NOT EXISTS course_lesson_progress_account_idx
  ON iveki.course_lesson_progress (account_id, completed_at DESC);
