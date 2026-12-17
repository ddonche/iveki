-- Course page: topic tags (shown as the breadcrumb), level, language, and the
-- "what you'll learn" and requirements lists.

ALTER TABLE iveki.courses
  ADD COLUMN IF NOT EXISTS tags text[] NOT NULL DEFAULT '{}' CHECK (cardinality(tags) <= 6),
  ADD COLUMN IF NOT EXISTS level text NOT NULL DEFAULT 'all' CHECK (level IN ('all', 'beginner', 'intermediate', 'advanced')),
  ADD COLUMN IF NOT EXISTS language text NOT NULL DEFAULT 'en' CHECK (char_length(language) BETWEEN 2 AND 8),
  ADD COLUMN IF NOT EXISTS learn_items text[] NOT NULL DEFAULT '{}' CHECK (cardinality(learn_items) <= 12),
  ADD COLUMN IF NOT EXISTS requirements text[] NOT NULL DEFAULT '{}' CHECK (cardinality(requirements) <= 8);

CREATE INDEX IF NOT EXISTS courses_tags_idx ON iveki.courses USING gin (tags);
