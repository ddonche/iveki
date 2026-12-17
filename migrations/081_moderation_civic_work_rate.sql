-- Moderation civic work pay (+2 pts / +0.020 IM per flag review, capped daily in application logic)

ALTER TABLE iveki.content_flags
  ADD COLUMN IF NOT EXISTS review_reward_points integer NOT NULL DEFAULT 0 CHECK (review_reward_points >= 0),
  ADD COLUMN IF NOT EXISTS review_reward_milli bigint NOT NULL DEFAULT 0 CHECK (review_reward_milli >= 0),
  ADD COLUMN IF NOT EXISTS review_reward_paid_at timestamptz;

CREATE INDEX IF NOT EXISTS content_flags_review_reward_idx
  ON iveki.content_flags (resolved_by, review_reward_paid_at DESC)
  WHERE review_reward_paid_at IS NOT NULL;

INSERT INTO iveki.civic_work_rates (work_type, label, description, amount_milli, enabled)
VALUES (
  'flag_review',
  'Moderation flag review',
  'Reviewing a submitted flag fix, dispute, or harm report.',
  20,
  true
)
ON CONFLICT (work_type) DO NOTHING;
