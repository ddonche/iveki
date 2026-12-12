-- Existing likes predate timestamps. Keep their counts without treating them
-- as engagement that happened on deployment day.
ALTER TABLE iveki.content_likes ADD COLUMN created_at timestamptz;
ALTER TABLE iveki.content_likes ALTER COLUMN created_at SET DEFAULT now();

CREATE INDEX content_likes_recent_idx
  ON iveki.content_likes (created_at DESC, content_id, account_id)
  WHERE created_at IS NOT NULL;
CREATE INDEX reposts_recent_idx ON iveki.reposts (created_at DESC, id DESC);
