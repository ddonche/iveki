CREATE TABLE iveki.forum_categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  portal_id uuid NOT NULL REFERENCES iveki.portals (id) ON DELETE CASCADE,
  slug text NOT NULL CHECK (char_length(slug) <= 60 AND slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 80),
  description text NOT NULL DEFAULT '' CHECK (char_length(description) <= 400),
  accent text NOT NULL CHECK (accent ~ '^(#[0-9a-f]{6}|[a-z]+)$'),
  position integer NOT NULL CHECK (position >= 0),
  UNIQUE (portal_id, slug),
  UNIQUE (portal_id, position) DEFERRABLE
);

CREATE TABLE iveki.forum_topics (
  content_id uuid PRIMARY KEY,
  kind text GENERATED ALWAYS AS ('topic'::text) STORED,
  category_id uuid NOT NULL REFERENCES iveki.forum_categories (id) ON DELETE RESTRICT,
  title text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 150),
  body text NOT NULL CHECK (char_length(btrim(body)) BETWEEN 1 AND 5000),
  FOREIGN KEY (content_id, kind) REFERENCES iveki.content (id, kind) ON DELETE CASCADE
);

CREATE INDEX forum_topics_category_idx ON iveki.forum_topics (category_id, content_id);

INSERT INTO iveki.permissions (action, admits_members) VALUES
  ('topic.create', true), ('topic.edit', true), ('topic.delete', true);
