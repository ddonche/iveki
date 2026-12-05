ALTER TABLE iveki.content ADD COLUMN edited_at timestamptz, ADD COLUMN deleted_at timestamptz;

INSERT INTO iveki.permissions (action, admits_members) VALUES
  ('post.edit', true), ('post.delete', true), ('reply.edit', true), ('reply.delete', true);

CREATE TABLE iveki.notifications (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  recipient_id uuid NOT NULL REFERENCES iveki.profiles (account_id) ON DELETE CASCADE,
  actor_id uuid NOT NULL REFERENCES iveki.profiles (account_id) ON DELETE CASCADE,
  reply_id uuid REFERENCES iveki.replies (content_id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  read_at timestamptz,
  CHECK (actor_id <> recipient_id)
);
CREATE INDEX notifications_inbox_idx ON iveki.notifications (recipient_id, id DESC);
CREATE INDEX notifications_unread_idx ON iveki.notifications (recipient_id, id DESC) WHERE read_at IS NULL;
CREATE UNIQUE INDEX notifications_follow_idx ON iveki.notifications (recipient_id, actor_id) WHERE reply_id IS NULL;
CREATE UNIQUE INDEX notifications_reply_idx ON iveki.notifications (reply_id) WHERE reply_id IS NOT NULL;
