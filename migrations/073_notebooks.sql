CREATE TABLE iveki.notebooks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES iveki.accounts (id) ON DELETE CASCADE,
  slug text NOT NULL CHECK (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$' AND char_length(slug) BETWEEN 2 AND 80),
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 120),
  description text NOT NULL DEFAULT '' CHECK (char_length(description) <= 500),
  kind text NOT NULL DEFAULT 'collection' CHECK (kind IN ('collection', 'guide')),
  visibility text NOT NULL DEFAULT 'public' CHECK (visibility IN ('public', 'private')),
  accent text NOT NULL DEFAULT 'crimson' CHECK (char_length(accent) BETWEEN 1 AND 32),
  portal_id uuid REFERENCES iveki.portals (id) ON DELETE SET NULL,
  forked_from_id uuid REFERENCES iveki.notebooks (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (owner_id, slug)
);

CREATE INDEX notebooks_owner_idx ON iveki.notebooks (owner_id, updated_at DESC);
CREATE INDEX notebooks_public_idx ON iveki.notebooks (visibility, updated_at DESC);
CREATE INDEX notebooks_portal_idx ON iveki.notebooks (portal_id) WHERE portal_id IS NOT NULL;

CREATE TABLE iveki.notebook_folders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  notebook_id uuid NOT NULL REFERENCES iveki.notebooks (id) ON DELETE CASCADE,
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 80),
  description text NOT NULL DEFAULT '' CHECK (char_length(description) <= 300),
  sort_mode text NOT NULL DEFAULT 'recent' CHECK (sort_mode IN ('recent', 'manual')),
  position integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX notebook_folders_notebook_idx ON iveki.notebook_folders (notebook_id, position ASC, created_at ASC);

CREATE TABLE iveki.notebook_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  notebook_id uuid NOT NULL REFERENCES iveki.notebooks (id) ON DELETE CASCADE,
  folder_id uuid NOT NULL REFERENCES iveki.notebook_folders (id) ON DELETE CASCADE,
  added_by uuid NOT NULL REFERENCES iveki.accounts (id) ON DELETE CASCADE,
  item_type text NOT NULL CHECK (item_type IN ('wiki', 'post', 'topic', 'trivia', 'portal', 'link', 'note')),
  target_url text NOT NULL DEFAULT '' CHECK (char_length(target_url) <= 2000),
  target_id uuid,
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 200),
  note text NOT NULL DEFAULT '' CHECK (char_length(note) <= 2000),
  position integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX notebook_items_folder_idx ON iveki.notebook_items (folder_id, position ASC, created_at DESC);
CREATE INDEX notebook_items_notebook_idx ON iveki.notebook_items (notebook_id, created_at DESC);

CREATE TABLE iveki.notebook_follows (
  notebook_id uuid NOT NULL REFERENCES iveki.notebooks (id) ON DELETE CASCADE,
  account_id uuid NOT NULL REFERENCES iveki.accounts (id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (notebook_id, account_id)
);

CREATE INDEX notebook_follows_account_idx ON iveki.notebook_follows (account_id, created_at DESC);
