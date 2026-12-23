-- What the first pass over the articles found (patterns, tags, report), kept so an import that restarts does not repeat that pass.
ALTER TABLE iveki.wiki_imports ADD COLUMN analysis jsonb;
