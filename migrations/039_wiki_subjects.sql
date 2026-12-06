CREATE TABLE iveki.wiki_subjects (
  id uuid PRIMARY KEY,
  slug text NOT NULL UNIQUE CHECK (char_length(slug) <= 80 AND slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 120),
  description text NOT NULL DEFAULT '' CHECK (char_length(description) <= 300),
  created_by uuid REFERENCES iveki.accounts (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX wiki_subjects_lower_name ON iveki.wiki_subjects (lower(name));

CREATE TABLE iveki.wiki_subject_aliases (
  id uuid PRIMARY KEY,
  subject_id uuid NOT NULL REFERENCES iveki.wiki_subjects (id) ON DELETE CASCADE,
  alias text NOT NULL CHECK (char_length(btrim(alias)) BETWEEN 1 AND 120),
  created_by uuid REFERENCES iveki.accounts (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX wiki_subject_aliases_unique ON iveki.wiki_subject_aliases (subject_id, lower(alias));
CREATE INDEX wiki_subject_aliases_lower ON iveki.wiki_subject_aliases (lower(alias));

CREATE TABLE iveki.wiki_subject_redirects (
  slug text PRIMARY KEY CHECK (char_length(slug) <= 80 AND slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  subject_id uuid NOT NULL REFERENCES iveki.wiki_subjects (id) ON DELETE CASCADE
);

ALTER TABLE iveki.wiki_articles
  ADD COLUMN subject_id uuid REFERENCES iveki.wiki_subjects (id) ON DELETE SET NULL;

CREATE INDEX wiki_articles_subject ON iveki.wiki_articles (subject_id) WHERE subject_id IS NOT NULL;

INSERT INTO iveki.permissions (action, admits_members)
VALUES ('wiki.subject.curate', false)
ON CONFLICT DO NOTHING;
