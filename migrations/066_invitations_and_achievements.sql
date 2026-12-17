CREATE TABLE iveki.site_growth_policy (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  registration_mode text NOT NULL DEFAULT 'open'
    CHECK (registration_mode IN ('open', 'closed_beta', 'invite_only')),
  default_invite_allowance integer NOT NULL DEFAULT 5
    CHECK (default_invite_allowance BETWEEN 0 AND 100),
  founding_beta_enabled boolean NOT NULL DEFAULT true,
  founding_beta_year smallint NOT NULL DEFAULT 2026
    CHECK (founding_beta_year BETWEEN 2024 AND 2100),
  invite_reward_points integer NOT NULL DEFAULT 25
    CHECK (invite_reward_points BETWEEN 0 AND 1000),
  replenish_on_activation boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO iveki.site_growth_policy (id) VALUES (true)
ON CONFLICT (id) DO NOTHING;

INSERT INTO iveki.civic_work_rates (work_type, label, amount_milli, enabled)
VALUES ('invite_activation', 'Invited member first contribution', 250, true)
ON CONFLICT (work_type) DO NOTHING;

ALTER TABLE iveki.accounts
  ADD COLUMN invite_allowance integer NOT NULL DEFAULT 5 CHECK (invite_allowance >= 0),
  ADD COLUMN invited_by_account_id uuid REFERENCES iveki.accounts(id) ON DELETE SET NULL,
  ADD COLUMN tracked_achievement_slug text;

CREATE TABLE iveki.invitations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE CHECK (char_length(code) BETWEEN 6 AND 32),
  inviter_id uuid NOT NULL REFERENCES iveki.accounts(id) ON DELETE CASCADE,
  note text NOT NULL DEFAULT '' CHECK (char_length(note) <= 120),
  accepted_by uuid UNIQUE REFERENCES iveki.accounts(id) ON DELETE SET NULL,
  accepted_at timestamptz,
  activated_at timestamptz,
  reward_points integer NOT NULL DEFAULT 0 CHECK (reward_points >= 0),
  reward_milli bigint NOT NULL DEFAULT 0 CHECK (reward_milli >= 0),
  reward_paid_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX invitations_inviter_idx ON iveki.invitations (inviter_id, created_at DESC);
CREATE INDEX invitations_code_upper_idx ON iveki.invitations (upper(code));

CREATE TABLE iveki.invitation_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL DEFAULT '' CHECK (char_length(name) <= 100),
  email text NOT NULL CHECK (char_length(email) BETWEEN 3 AND 254),
  note text NOT NULL DEFAULT '' CHECK (char_length(note) <= 500),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'declined')),
  invitation_id uuid REFERENCES iveki.invitations(id) ON DELETE SET NULL,
  reviewed_by uuid REFERENCES iveki.accounts(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX invitation_requests_status_idx ON iveki.invitation_requests (status, created_at DESC);

CREATE TABLE iveki.account_achievements (
  account_id uuid NOT NULL REFERENCES iveki.accounts(id) ON DELETE CASCADE,
  slug text NOT NULL CHECK (char_length(slug) BETWEEN 1 AND 64),
  progress integer NOT NULL DEFAULT 0 CHECK (progress >= 0),
  target integer NOT NULL DEFAULT 1 CHECK (target >= 1),
  unlocked_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (account_id, slug)
);

CREATE INDEX account_achievements_unlocked_idx
  ON iveki.account_achievements (account_id, unlocked_at DESC NULLS LAST);

-- Award Founding Member — 2026 badge to all existing beta accounts.
INSERT INTO iveki.account_achievements (account_id, slug, progress, target, unlocked_at)
SELECT id, 'founding-member-2026', 1, 1, COALESCE(created_at, now())
FROM iveki.accounts
ON CONFLICT (account_id, slug) DO NOTHING;
