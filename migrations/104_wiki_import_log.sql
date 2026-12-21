-- A running import writes what it is doing here, so the Import page can show a live log.
CREATE TABLE iveki.wiki_import_log (
  seq bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  import_id uuid NOT NULL REFERENCES iveki.wiki_imports (id) ON DELETE CASCADE,
  at timestamptz NOT NULL DEFAULT now(),
  text text NOT NULL
);
CREATE INDEX wiki_import_log_job ON iveki.wiki_import_log (import_id, seq);

-- Pages read during the scan are kept until the import finishes, so importing does not read the wiki again.
CREATE TABLE iveki.wiki_import_pages (
  import_id uuid NOT NULL REFERENCES iveki.wiki_imports (id) ON DELETE CASCADE,
  title text NOT NULL,
  page jsonb NOT NULL,
  PRIMARY KEY (import_id, title)
);
