CREATE TABLE iveki.wiki_contributions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES iveki.accounts (id) ON DELETE CASCADE,
  content_id uuid NOT NULL REFERENCES iveki.wiki_articles (content_id) ON DELETE CASCADE,
  revision integer,
  portal_id uuid REFERENCES iveki.portals (id) ON DELETE SET NULL,
  category_id uuid REFERENCES iveki.wiki_categories (id) ON DELETE SET NULL,
  mode text NOT NULL CHECK (mode IN ('infobox', 'intro', 'section', 'reference', 'verify', 'image')),
  action text NOT NULL DEFAULT 'submit' CHECK (action IN ('submit', 'not_applicable', 'unknown')),
  target_key text NOT NULL DEFAULT '',
  points integer NOT NULL DEFAULT 0 CHECK (points >= 0),
  has_source boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX wiki_contributions_account_idx
  ON iveki.wiki_contributions (account_id, created_at DESC);
CREATE INDEX wiki_contributions_article_idx
  ON iveki.wiki_contributions (content_id, mode, target_key);
CREATE INDEX wiki_contributions_category_idx
  ON iveki.wiki_contributions (account_id, category_id)
  WHERE category_id IS NOT NULL;

CREATE TABLE iveki.wiki_contribution_field_states (
  content_id uuid NOT NULL REFERENCES iveki.wiki_articles (content_id) ON DELETE CASCADE,
  mode text NOT NULL CHECK (mode IN ('infobox', 'intro', 'section', 'reference', 'verify', 'image')),
  target_key text NOT NULL,
  state text NOT NULL CHECK (state IN ('not_applicable', 'unknown')),
  marked_by uuid NOT NULL REFERENCES iveki.accounts (id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (content_id, mode, target_key)
);

CREATE TABLE iveki.wiki_contribution_skips (
  account_id uuid NOT NULL REFERENCES iveki.accounts (id) ON DELETE CASCADE,
  content_id uuid NOT NULL REFERENCES iveki.wiki_articles (content_id) ON DELETE CASCADE,
  mode text NOT NULL CHECK (mode IN ('infobox', 'intro', 'section', 'reference', 'verify', 'image')),
  target_key text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (account_id, content_id, mode, target_key)
);
