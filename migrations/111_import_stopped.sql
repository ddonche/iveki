-- An owner can stop an import; it can be continued later.
ALTER TABLE iveki.wiki_imports DROP CONSTRAINT IF EXISTS wiki_imports_status_check;
ALTER TABLE iveki.wiki_imports ADD CONSTRAINT wiki_imports_status_check CHECK (status IN ('scanning', 'ready', 'importing', 'done', 'failed', 'stopped'));
