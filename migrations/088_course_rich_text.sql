ALTER TABLE iveki.courses
  ADD COLUMN IF NOT EXISTS rich_description jsonb,
  ADD COLUMN IF NOT EXISTS rich_learn jsonb,
  ADD COLUMN IF NOT EXISTS rich_requirements jsonb;
