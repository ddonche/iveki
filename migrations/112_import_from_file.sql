-- An import reads either a live wiki's API or an uploaded export file.
ALTER TABLE iveki.wiki_imports ADD COLUMN kind text NOT NULL DEFAULT 'api' CHECK (kind IN ('api', 'file'));
