-- Old revisions are read from the source wiki into this table while an import runs, then written as article
-- revisions and deleted with the job. Nothing here is read by the site.
CREATE TABLE iveki.wiki_import_revisions (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  import_id uuid NOT NULL REFERENCES iveki.wiki_imports (id) ON DELETE CASCADE,
  title text NOT NULL,
  at timestamptz NOT NULL,
  editor text NOT NULL DEFAULT '',
  summary text NOT NULL DEFAULT '',
  text text NOT NULL
);
CREATE INDEX wiki_import_revisions_title ON iveki.wiki_import_revisions (import_id, title, id);

-- Who made an imported revision on the original wiki, and what they said about it.
CREATE TABLE iveki.wiki_revision_origin (
  content_id uuid NOT NULL,
  revision integer NOT NULL,
  editor text NOT NULL DEFAULT '' CHECK (char_length(editor) <= 120),
  summary text NOT NULL DEFAULT '' CHECK (char_length(summary) <= 500),
  PRIMARY KEY (content_id, revision),
  FOREIGN KEY (content_id, revision) REFERENCES iveki.wiki_article_revisions (content_id, revision) ON DELETE CASCADE
);
