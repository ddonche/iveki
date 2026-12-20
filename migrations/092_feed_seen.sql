-- What each member was last shown in the Recommended feed, so the same posts are not offered again straight away.
CREATE TABLE iveki.feed_seen (
  account_id uuid NOT NULL REFERENCES iveki.accounts(id) ON DELETE CASCADE,
  feed_id uuid NOT NULL,
  seen_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (account_id, feed_id)
);
CREATE INDEX feed_seen_recent ON iveki.feed_seen (account_id, seen_at DESC);
