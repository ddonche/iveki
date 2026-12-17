ALTER TABLE iveki.authorization_requests
  ADD COLUMN IF NOT EXISTS invite_code text;

ALTER TABLE iveki.notifications
  ADD COLUMN IF NOT EXISTS invitation_id uuid REFERENCES iveki.invitations (id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS invitation_event text CHECK (invitation_event IS NULL OR invitation_event IN ('joined', 'activated'));

ALTER TABLE iveki.notifications
  ADD CONSTRAINT notifications_invitation_pair_chk CHECK ((invitation_id IS NULL) = (invitation_event IS NULL)),
  ADD CONSTRAINT notifications_invitation_exclusive_chk CHECK (invitation_id IS NULL OR (reply_id IS NULL AND mention_id IS NULL));

DROP INDEX IF EXISTS iveki.notifications_follow_idx;
CREATE UNIQUE INDEX notifications_follow_idx
  ON iveki.notifications (recipient_id, actor_id)
  WHERE reply_id IS NULL AND mention_id IS NULL AND invitation_id IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS notifications_invitation_idx
  ON iveki.notifications (invitation_id, invitation_event)
  WHERE invitation_id IS NOT NULL;
