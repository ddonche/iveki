CREATE TABLE iveki.content_profile_links (
  content_id uuid NOT NULL REFERENCES iveki.content (id) ON DELETE CASCADE,
  username text NOT NULL,
  account_id uuid REFERENCES iveki.profiles (account_id) ON DELETE SET NULL,
  PRIMARY KEY (content_id, username)
);
