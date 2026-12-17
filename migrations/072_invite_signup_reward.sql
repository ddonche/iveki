ALTER TABLE iveki.site_growth_policy
  ADD COLUMN IF NOT EXISTS invite_signup_points integer NOT NULL DEFAULT 5
    CHECK (invite_signup_points BETWEEN 0 AND 1000);

INSERT INTO iveki.civic_work_rates (work_type, label, description, amount_milli, enabled)
VALUES (
  'invite_signup',
  'Invited member signed up',
  'Paid when someone joins Iveki using your personal invitation',
  50,
  true
)
ON CONFLICT (work_type) DO NOTHING;

ALTER TABLE iveki.invitations
  ADD COLUMN IF NOT EXISTS signup_reward_points integer NOT NULL DEFAULT 0 CHECK (signup_reward_points >= 0),
  ADD COLUMN IF NOT EXISTS signup_reward_milli bigint NOT NULL DEFAULT 0 CHECK (signup_reward_milli >= 0),
  ADD COLUMN IF NOT EXISTS signup_reward_paid_at timestamptz;
