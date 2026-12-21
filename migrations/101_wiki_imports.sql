-- A wiki import is read first (scan), then run once the portal owner confirms. The row holds the report and the result log.
CREATE TABLE iveki.wiki_imports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  portal_id uuid NOT NULL REFERENCES iveki.portals (id) ON DELETE CASCADE,
  started_by uuid NOT NULL REFERENCES iveki.accounts (id),
  source text NOT NULL CHECK (char_length(source) <= 300),
  site_name text NOT NULL DEFAULT '',
  api text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'scanning' CHECK (status IN ('scanning', 'ready', 'importing', 'done', 'failed')),
  progress integer NOT NULL DEFAULT 0,
  total integer NOT NULL DEFAULT 0,
  report jsonb,
  result jsonb,
  error text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX wiki_imports_portal ON iveki.wiki_imports (portal_id, created_at DESC);
