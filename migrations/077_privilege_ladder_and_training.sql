ALTER TABLE iveki.permissions
  ADD COLUMN IF NOT EXISTS training_tier text;

CREATE TABLE IF NOT EXISTS iveki.privilege_certifications (
  account_id uuid NOT NULL REFERENCES iveki.accounts (id) ON DELETE CASCADE,
  training_tier text NOT NULL CHECK (btrim(training_tier) <> ''),
  version integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  score integer NOT NULL CHECK (score >= 0),
  total integer NOT NULL CHECK (total > 0 AND score <= total),
  passed_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz,
  PRIMARY KEY (account_id, training_tier)
);

CREATE INDEX IF NOT EXISTS privilege_certifications_active_idx
  ON iveki.privilege_certifications (account_id)
  WHERE revoked_at IS NULL;

-- Citizen rights (0 rep, open to every member out of the gate)
INSERT INTO iveki.permissions (action, admits_members, minimum_reputation, training_tier) VALUES
  ('flag.harm', true, 0, NULL),
  ('proposal.create', true, 0, NULL),
  ('proposal.advance', true, 0, NULL),
  ('legislation.deliberate', true, 0, NULL)
ON CONFLICT (action) DO UPDATE
  SET admits_members = EXCLUDED.admits_members,
      minimum_reputation = EXCLUDED.minimum_reputation,
      training_tier = EXCLUDED.training_tier;

-- Earned 10-tier privilege & civic ladder (reputation + training gated)
INSERT INTO iveki.permissions (action, admits_members, minimum_reputation, training_tier) VALUES
  ('contribution.evaluate', false, 5, 'quality-basics'),
  ('flag.housekeeping', false, 5, 'quality-basics'),
  ('answer.mark', false, 15, 'accuracy-sources'),
  ('question.duplicate', false, 15, 'accuracy-sources'),
  ('flag.accuracy', false, 15, 'accuracy-sources'),
  ('wiki.subject.curate', false, 35, 'curation-standards'),
  ('flag.argument', false, 50, 'logic-fallacies'),
  ('flag.review', false, 85, 'moderation-review'),
  ('dispute.jury', false, 140, 'jury-duty'),
  ('dispute.judge', false, 225, 'judicial-procedure'),
  ('deliberation.moderate', false, 350, 'deliberation-synthesis'),
  ('legislation.vote', false, 500, 'legislative-duty'),
  ('office.eligible', false, 750, 'public-office')
ON CONFLICT (action) DO UPDATE
  SET admits_members = EXCLUDED.admits_members,
      minimum_reputation = EXCLUDED.minimum_reputation,
      training_tier = EXCLUDED.training_tier;
