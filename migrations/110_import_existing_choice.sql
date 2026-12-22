-- What an import does with an article that is already in the wiki: leave it as it is, or replace its text with the source wiki's.
ALTER TABLE iveki.wiki_imports ADD COLUMN on_existing text NOT NULL DEFAULT 'skip' CHECK (on_existing IN ('skip', 'overwrite'));
