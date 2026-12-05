CREATE SCHEMA IF NOT EXISTS iveki;

CREATE TABLE iveki.accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE iveki.identities (
  issuer text NOT NULL,
  subject text NOT NULL,
  account_id uuid NOT NULL REFERENCES iveki.accounts (id) ON DELETE CASCADE,
  PRIMARY KEY (issuer, subject)
);
CREATE INDEX identities_account_idx ON iveki.identities (account_id);

CREATE TABLE iveki.passwords (
  account_id uuid PRIMARY KEY REFERENCES iveki.accounts (id) ON DELETE CASCADE,
  password_hash text NOT NULL
);

CREATE TABLE iveki.profiles (
  account_id uuid PRIMARY KEY REFERENCES iveki.accounts (id) ON DELETE CASCADE,
  display_name text NOT NULL CHECK (char_length(display_name) BETWEEN 1 AND 80),
  bio text NOT NULL DEFAULT '' CHECK (char_length(bio) <= 2000),
  website text
);

CREATE TABLE iveki.usernames (
  username text PRIMARY KEY CHECK (username ~ '^[a-z0-9][a-z0-9_-]{2,29}$'),
  account_id uuid NOT NULL REFERENCES iveki.accounts (id) ON DELETE CASCADE,
  is_current boolean NOT NULL DEFAULT true
);
CREATE UNIQUE INDEX usernames_current_idx ON iveki.usernames (account_id) WHERE is_current;

CREATE TABLE iveki.sessions (
  token_hash text PRIMARY KEY,
  account_id uuid NOT NULL REFERENCES iveki.accounts (id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);
CREATE INDEX sessions_account_idx ON iveki.sessions (account_id);
CREATE INDEX sessions_expiry_idx ON iveki.sessions (expires_at);

CREATE TABLE iveki.authorization_requests (
  state_hash text PRIMARY KEY,
  code_verifier text NOT NULL,
  nonce text NOT NULL,
  expires_at timestamptz NOT NULL
);
CREATE INDEX authorization_requests_expiry_idx ON iveki.authorization_requests (expires_at);

CREATE TABLE iveki.registrations (
  token_hash text PRIMARY KEY,
  issuer text NOT NULL,
  subject text NOT NULL,
  expires_at timestamptz NOT NULL
);
CREATE INDEX registrations_expiry_idx ON iveki.registrations (expires_at);

CREATE TABLE iveki.permissions (
  action text PRIMARY KEY,
  admits_members boolean NOT NULL DEFAULT false,
  minimum_reputation integer,
  CHECK (minimum_reputation IS NULL OR minimum_reputation >= 0)
);
INSERT INTO iveki.permissions (action, admits_members) VALUES
  ('profile.update', true), ('account.update', true),
  ('follow.create', true), ('follow.remove', true), ('post.create', true),
  ('contribution.evaluate', false), ('content.flag', false), ('flag.review', false);

CREATE TABLE iveki.reputation_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  account_id uuid NOT NULL REFERENCES iveki.accounts (id),
  source_key text NOT NULL CHECK (source_key <> ''),
  amount integer NOT NULL CHECK (amount <> 0),
  reason text NOT NULL CHECK (btrim(reason) <> ''),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (account_id, source_key)
);

CREATE TABLE iveki.privilege_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  account_id uuid NOT NULL REFERENCES iveki.accounts (id),
  action text NOT NULL REFERENCES iveki.permissions (action),
  decision text NOT NULL CHECK (decision IN ('grant', 'restrict', 'reset')),
  reason text NOT NULL CHECK (btrim(reason) <> ''),
  actor_id uuid REFERENCES iveki.accounts (id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX privilege_events_latest_idx ON iveki.privilege_events (account_id, action, id DESC);

CREATE TABLE iveki.content (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL,
  author_id uuid NOT NULL REFERENCES iveki.accounts (id),
  owner_id uuid NOT NULL REFERENCES iveki.accounts (id),
  publication text NOT NULL DEFAULT 'published' CHECK (publication IN ('draft', 'published', 'withdrawn')),
  visibility text NOT NULL DEFAULT 'public' CHECK (visibility IN ('public', 'private')),
  moderation text NOT NULL DEFAULT 'visible' CHECK (moderation IN ('visible', 'hidden')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, kind)
);
CREATE INDEX content_author_idx ON iveki.content (author_id, created_at DESC, id DESC);
CREATE INDEX content_public_idx ON iveki.content (kind, created_at DESC, id DESC)
  WHERE publication = 'published' AND visibility = 'public' AND moderation = 'visible';
