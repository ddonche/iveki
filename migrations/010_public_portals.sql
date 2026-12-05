CREATE TABLE iveki.portals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES iveki.accounts (id),
  slug text NOT NULL UNIQUE CHECK (char_length(slug) <= 60 AND slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 80),
  description text NOT NULL DEFAULT '' CHECK (char_length(description) <= 400),
  welcome text NOT NULL DEFAULT '' CHECK (char_length(welcome) <= 2000),
  accent text NOT NULL DEFAULT 'indigo' CHECK (accent IN ('indigo', 'blue', 'teal', 'amber', 'rose')),
  created_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO iveki.permissions (action, admits_members) VALUES
  ('portal.create', true), ('portal.update', true);
