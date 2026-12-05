CREATE TABLE iveki.follows (
  follower_id uuid NOT NULL REFERENCES iveki.accounts (id) ON DELETE CASCADE,
  followed_id uuid NOT NULL REFERENCES iveki.accounts (id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (follower_id, followed_id),
  CHECK (follower_id <> followed_id)
);
CREATE INDEX follows_followed_idx ON iveki.follows (followed_id, follower_id);

CREATE TABLE iveki.posts (
  content_id uuid PRIMARY KEY,
  kind text GENERATED ALWAYS AS ('post'::text) STORED,
  designation text NOT NULL CHECK (designation IN ('opinion', 'claim')),
  body text NOT NULL CHECK (char_length(btrim(body)) BETWEEN 1 AND 5000),
  FOREIGN KEY (content_id, kind) REFERENCES iveki.content (id, kind) ON DELETE CASCADE
);

CREATE TABLE iveki.profile_media (
  account_id uuid NOT NULL REFERENCES iveki.accounts (id) ON DELETE CASCADE,
  slot text NOT NULL CHECK (slot IN ('avatar', 'banner')),
  object_id uuid NOT NULL UNIQUE,
  mime text NOT NULL CHECK (mime IN ('image/jpeg', 'image/png', 'image/webp')),
  PRIMARY KEY (account_id, slot)
);
