-- Add Concede + Public Community Notes to content_flags, and flag notifications to notifications

ALTER TABLE iveki.content_flags
  DROP CONSTRAINT IF EXISTS content_flags_status_check;

ALTER TABLE iveki.content_flags
  ADD CONSTRAINT content_flags_status_check
  CHECK (status IN ('open', 'pending_review', 'disputed', 'resolved', 'dismissed', 'actioned', 'conceded'));

ALTER TABLE iveki.content_flags
  ADD COLUMN IF NOT EXISTS public_note text NOT NULL DEFAULT '' CHECK (char_length(public_note) <= 1500),
  ADD COLUMN IF NOT EXISTS conceded_at timestamptz;

CREATE INDEX IF NOT EXISTS content_flags_public_notes_idx
  ON iveki.content_flags (content_id, resolved_at DESC)
  WHERE status IN ('conceded', 'actioned') AND btrim(public_note) <> '';

ALTER TABLE iveki.notifications
  ADD COLUMN IF NOT EXISTS flag_id uuid REFERENCES iveki.content_flags (id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS flag_content_id uuid REFERENCES iveki.content (id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS flag_event text CHECK (flag_event IS NULL OR flag_event IN ('flagged', 'mod_reply', 'resolved'));

ALTER TABLE iveki.notifications
  DROP CONSTRAINT IF EXISTS notifications_flag_pair_chk,
  DROP CONSTRAINT IF EXISTS notifications_flag_exclusive_chk;

ALTER TABLE iveki.notifications
  ADD CONSTRAINT notifications_flag_pair_chk CHECK ((flag_content_id IS NULL) = (flag_event IS NULL)),
  ADD CONSTRAINT notifications_flag_exclusive_chk CHECK (flag_content_id IS NULL OR (reply_id IS NULL AND mention_id IS NULL AND invitation_id IS NULL));

DROP INDEX IF EXISTS iveki.notifications_follow_idx;
CREATE UNIQUE INDEX notifications_follow_idx
  ON iveki.notifications (recipient_id, actor_id)
  WHERE reply_id IS NULL AND mention_id IS NULL AND invitation_id IS NULL AND flag_content_id IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS notifications_flag_opened_idx
  ON iveki.notifications (recipient_id, flag_id, flag_event)
  WHERE flag_id IS NOT NULL AND flag_event = 'flagged';
