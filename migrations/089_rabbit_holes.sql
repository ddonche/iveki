-- Rabbit Holes: chains of connected facts. Every fact is a post (so likes, replies, flags,
-- notebooks and sharing work as they do for any post) with a side row that places it in the tree.
CREATE TABLE iveki.rabbit_holes (
  content_id uuid PRIMARY KEY REFERENCES iveki.content (id) ON DELETE CASCADE,
  title text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 3 AND 120),
  tags text[] NOT NULL DEFAULT '{}'
);

CREATE TABLE iveki.rabbit_facts (
  content_id uuid PRIMARY KEY REFERENCES iveki.content (id) ON DELETE CASCADE,
  hole_id uuid NOT NULL REFERENCES iveki.rabbit_holes (content_id) ON DELETE CASCADE,
  -- A fact may be corrected or withdrawn, but it never removes the facts built on it.
  parent_id uuid REFERENCES iveki.rabbit_facts (content_id) ON DELETE RESTRICT,
  depth integer NOT NULL CHECK (depth >= 1),
  connection text CHECK (connection IS NULL OR char_length(btrim(connection)) BETWEEN 1 AND 40),
  source_url text CHECK (source_url IS NULL OR (char_length(source_url) <= 500 AND source_url ~* '^https?://')),
  source_label text CHECK (source_label IS NULL OR char_length(source_label) <= 120),
  source_added_by uuid REFERENCES iveki.accounts (id),
  source_added_at timestamptz,
  source_points smallint NOT NULL DEFAULT 0 CHECK (source_points >= 0),
  submission_key uuid UNIQUE,
  CHECK ((parent_id IS NULL) = (depth = 1)),
  CHECK ((parent_id IS NULL) = (connection IS NULL)),
  CHECK ((source_url IS NULL) = (source_added_by IS NULL))
);
CREATE INDEX rabbit_facts_parent ON iveki.rabbit_facts (parent_id);
CREATE INDEX rabbit_facts_hole ON iveki.rabbit_facts (hole_id);
CREATE INDEX rabbit_facts_unsourced ON iveki.rabbit_facts (hole_id) WHERE source_url IS NULL;

-- Starting and extending are open to members. Adding a source to someone else's fact is paid
-- work, so it needs reputation (no training tier, unlike flag.accuracy).
INSERT INTO iveki.permissions (action, admits_members, minimum_reputation, training_tier) VALUES
  ('rabbit.create', true, NULL, NULL),
  ('rabbit.extend', true, NULL, NULL),
  ('rabbit.source', false, 15, NULL);

INSERT INTO iveki.civic_work_rates (work_type, label, description, amount_milli, enabled) VALUES
  ('rabbit_fact', 'Rabbit Hole fact', 'Adding a connected fact to a Rabbit Hole.', 10, true),
  ('rabbit_source_own', 'Rabbit Hole source (own fact)', 'Adding a source to your own Rabbit Hole fact.', 10, true),
  ('rabbit_source_other', 'Rabbit Hole source (another member''s fact)', 'Adding a missing source to another member''s Rabbit Hole fact.', 20, true);
