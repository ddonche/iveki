-- Course page fields from the approved course mockup. price_cents stays the
-- current selling price; list_price_cents is the optional struck-through price.
-- No payment provider is connected yet, so these only drive what the page shows.
ALTER TABLE iveki.courses
  ADD COLUMN IF NOT EXISTS list_price_cents integer CHECK (list_price_cents IS NULL OR list_price_cents >= 0),
  ADD COLUMN IF NOT EXISTS sale_ends_at timestamptz,
  ADD COLUMN IF NOT EXISTS instructor_title text NOT NULL DEFAULT '' CHECK (char_length(instructor_title) <= 120),
  ADD COLUMN IF NOT EXISTS certificate boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS guarantee_days integer CHECK (guarantee_days IS NULL OR guarantee_days BETWEEN 1 AND 365),
  ADD COLUMN IF NOT EXISTS includes text[] NOT NULL DEFAULT '{}' CHECK (cardinality(includes) <= 6);

ALTER TABLE iveki.course_lessons
  ADD COLUMN IF NOT EXISTS is_preview boolean NOT NULL DEFAULT false;
