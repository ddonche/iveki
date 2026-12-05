ALTER TABLE iveki.content_profile_links ADD COLUMN mentioned boolean NOT NULL DEFAULT false;

ALTER TABLE iveki.notifications ADD COLUMN mention_id uuid REFERENCES iveki.content (id) ON DELETE CASCADE;
ALTER TABLE iveki.notifications ADD CHECK (reply_id IS NULL OR mention_id IS NULL);
DROP INDEX iveki.notifications_follow_idx;
CREATE UNIQUE INDEX notifications_follow_idx ON iveki.notifications (recipient_id, actor_id)
  WHERE reply_id IS NULL AND mention_id IS NULL;
CREATE UNIQUE INDEX notifications_mention_idx ON iveki.notifications (mention_id, recipient_id) WHERE mention_id IS NOT NULL;
