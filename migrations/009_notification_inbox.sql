ALTER TABLE iveki.notifications ADD COLUMN dismissed_at timestamptz;

DROP INDEX iveki.notifications_unread_idx;
CREATE INDEX notifications_unread_idx ON iveki.notifications (recipient_id, id DESC)
  WHERE read_at IS NULL AND dismissed_at IS NULL;
