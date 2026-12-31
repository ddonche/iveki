-- Emails about people a member invited can be turned off on their own. They were always sent before, so they start on.
ALTER TABLE iveki.accounts ADD COLUMN email_notify_invitations boolean NOT NULL DEFAULT true;
-- New members start with emails about new followers. Accounts that already exist keep their choice.
ALTER TABLE iveki.accounts ALTER COLUMN email_notify_follows SET DEFAULT true;
