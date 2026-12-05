CREATE TABLE iveki.wiki_patterns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  portal_id uuid REFERENCES iveki.portals (id) ON DELETE SET NULL,
  origin_name text NOT NULL,
  current_revision integer NOT NULL DEFAULT 1 CHECK (current_revision > 0),
  shared boolean NOT NULL DEFAULT false,
  source_id uuid,
  source_revision integer,
  CHECK ((source_id IS NULL) = (source_revision IS NULL)),
  CHECK (source_id IS DISTINCT FROM id)
);

CREATE TABLE iveki.wiki_pattern_revisions (
  pattern_id uuid NOT NULL REFERENCES iveki.wiki_patterns (id),
  revision integer NOT NULL CHECK (revision > 0),
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 80),
  description text NOT NULL CHECK (char_length(description) <= 400),
  fields jsonb NOT NULL CHECK (jsonb_typeof(fields) = 'array' AND jsonb_array_length(fields) BETWEEN 1 AND 24),
  has_image boolean NOT NULL,
  PRIMARY KEY (pattern_id, revision)
);

ALTER TABLE iveki.wiki_patterns
  ADD FOREIGN KEY (id, current_revision) REFERENCES iveki.wiki_pattern_revisions (pattern_id, revision)
    DEFERRABLE INITIALLY DEFERRED,
  ADD FOREIGN KEY (source_id, source_revision) REFERENCES iveki.wiki_pattern_revisions (pattern_id, revision);

CREATE INDEX wiki_patterns_portal ON iveki.wiki_patterns (portal_id);
CREATE INDEX wiki_patterns_shared ON iveki.wiki_patterns (id) WHERE shared;
