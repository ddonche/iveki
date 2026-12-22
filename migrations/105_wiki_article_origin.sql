-- Where an imported article came from: when it was first written on the original wiki, who edited it, and how often.
-- The article's own created date is set to the original creation date; this keeps the rest of the original history.
CREATE TABLE iveki.wiki_article_origin (
  content_id uuid PRIMARY KEY REFERENCES iveki.wiki_articles (content_id) ON DELETE CASCADE,
  site text NOT NULL CHECK (char_length(site) <= 120),
  created_at timestamptz NOT NULL,
  created_by text NOT NULL DEFAULT '' CHECK (char_length(created_by) <= 120),
  edited_at timestamptz NOT NULL,
  edited_by text NOT NULL DEFAULT '' CHECK (char_length(edited_by) <= 120),
  edit_count integer NOT NULL CHECK (edit_count > 0),
  editor_count integer NOT NULL CHECK (editor_count > 0),
  editors jsonb NOT NULL DEFAULT '[]'
);
