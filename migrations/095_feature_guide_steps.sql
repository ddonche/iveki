-- The first expansion of a feature guide: up to three short steps, each with an icon, a title and a sentence.
ALTER TABLE iveki.feature_guide_translations
  ADD COLUMN steps jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(steps) = 'array' AND jsonb_array_length(steps) <= 3);
