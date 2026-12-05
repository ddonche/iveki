CREATE TABLE iveki.content_likes (
  content_id uuid NOT NULL REFERENCES iveki.content (id) ON DELETE CASCADE,
  account_id uuid NOT NULL REFERENCES iveki.profiles (account_id) ON DELETE CASCADE,
  PRIMARY KEY (content_id, account_id)
);

CREATE TABLE iveki.bookmarks (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  account_id uuid NOT NULL REFERENCES iveki.profiles (account_id) ON DELETE CASCADE,
  content_id uuid NOT NULL REFERENCES iveki.content (id) ON DELETE CASCADE,
  UNIQUE (account_id, content_id)
);
CREATE INDEX bookmarks_saved_idx ON iveki.bookmarks (account_id, id DESC);

INSERT INTO iveki.permissions (action, admits_members) VALUES
  ('like.create', true), ('like.remove', true), ('bookmark.create', true), ('bookmark.remove', true);
