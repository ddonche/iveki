-- When a new member's welcome email was sent, so it is sent once.
ALTER TABLE iveki.accounts ADD COLUMN welcome_email_sent_at timestamptz;
