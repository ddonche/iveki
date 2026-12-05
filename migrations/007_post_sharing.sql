CREATE TABLE iveki.reposts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES iveki.profiles (account_id) ON DELETE CASCADE,
  post_id uuid NOT NULL REFERENCES iveki.posts (content_id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (account_id, post_id)
);
CREATE INDEX reposts_post_idx ON iveki.reposts (post_id);

CREATE TABLE iveki.post_quotes (
  post_id uuid PRIMARY KEY REFERENCES iveki.posts (content_id) ON DELETE CASCADE,
  original_id uuid REFERENCES iveki.posts (content_id) ON DELETE SET NULL,
  CHECK (post_id <> original_id)
);

INSERT INTO iveki.permissions (action, admits_members) VALUES ('repost.create', true), ('repost.remove', true);
