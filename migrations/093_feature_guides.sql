-- Plain-language guides that sit on each feature's page. Content is edited in place by people holding guides.edit.
CREATE TABLE iveki.feature_guides (
  feature text PRIMARY KEY CHECK (feature ~ '^[a-z][a-z-]{0,31}$'),
  icon text NOT NULL DEFAULT 'question',
  related text[] NOT NULL DEFAULT '{}',
  updated_by uuid REFERENCES iveki.accounts(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE iveki.feature_guide_translations (
  feature text NOT NULL REFERENCES iveki.feature_guides(feature) ON DELETE CASCADE,
  locale text NOT NULL CHECK (locale ~ '^[a-z]{2}$'),
  heading text NOT NULL DEFAULT '',
  summary text NOT NULL DEFAULT '',
  body_text text NOT NULL DEFAULT '',
  body_document jsonb,
  updated_by uuid REFERENCES iveki.accounts(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (feature, locale)
);

-- Every change is recorded with what it replaced.
CREATE TABLE iveki.feature_guide_edits (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  feature text NOT NULL,
  locale text NOT NULL,
  account_id uuid REFERENCES iveki.accounts(id) ON DELETE SET NULL,
  previous jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO iveki.permissions (action, admits_members) VALUES ('guides.edit', false);
