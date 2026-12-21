-- What a running import is doing right now, shown on the Import page.
ALTER TABLE iveki.wiki_imports ADD COLUMN step text NOT NULL DEFAULT '';
