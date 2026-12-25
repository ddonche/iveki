-- How much of a live wiki's edit history an import copies, and which tags an import created (so removing the import can remove them).
ALTER TABLE iveki.wiki_imports ADD COLUMN history_mode text NOT NULL DEFAULT 'all' CHECK (history_mode IN ('all', 'latest'));
ALTER TABLE iveki.wiki_tags ADD COLUMN import_id uuid REFERENCES iveki.wiki_imports (id) ON DELETE SET NULL;
CREATE INDEX wiki_tags_import ON iveki.wiki_tags (import_id) WHERE import_id IS NOT NULL;
