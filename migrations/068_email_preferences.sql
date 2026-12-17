ALTER TABLE iveki.accounts
  ADD COLUMN IF NOT EXISTS email text,
  ADD COLUMN IF NOT EXISTS email_notifications_enabled boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS email_notify_replies boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS email_notify_mentions boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS email_notify_follows boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS email_unsubscribe_token text;

CREATE UNIQUE INDEX IF NOT EXISTS accounts_email_unsubscribe_token_idx
  ON iveki.accounts (email_unsubscribe_token)
  WHERE email_unsubscribe_token IS NOT NULL;

ALTER TABLE iveki.invitations
  ADD COLUMN IF NOT EXISTS recipient_email text,
  ADD COLUMN IF NOT EXISTS emailed_at timestamptz;
