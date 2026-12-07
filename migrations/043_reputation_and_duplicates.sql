INSERT INTO iveki.permissions (action, admits_members, minimum_reputation)
VALUES ('question.duplicate', false, 15)
ON CONFLICT (action) DO UPDATE SET minimum_reputation = EXCLUDED.minimum_reputation;

UPDATE iveki.permissions SET minimum_reputation = 5 WHERE action = 'contribution.evaluate' AND minimum_reputation IS NULL;
UPDATE iveki.permissions SET minimum_reputation = 10 WHERE action = 'answer.mark' AND minimum_reputation IS NULL;

CREATE TABLE iveki.reputation_awards (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  content_id uuid NOT NULL REFERENCES iveki.content (id) ON DELETE CASCADE,
  target_revision integer NOT NULL DEFAULT 0 CHECK (target_revision >= 0),
  awarder_id uuid NOT NULL REFERENCES iveki.accounts (id) ON DELETE CASCADE,
  recipient_id uuid NOT NULL REFERENCES iveki.accounts (id) ON DELETE CASCADE,
  amount integer NOT NULL DEFAULT 1 CHECK (amount > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (awarder_id <> recipient_id),
  UNIQUE (content_id, target_revision, awarder_id)
);

CREATE INDEX reputation_awards_content_idx
  ON iveki.reputation_awards (content_id, target_revision);
CREATE INDEX reputation_awards_awarder_day_idx
  ON iveki.reputation_awards (awarder_id, created_at DESC);
CREATE INDEX reputation_awards_recipient_idx
  ON iveki.reputation_awards (recipient_id, created_at DESC);

CREATE TABLE iveki.question_duplicates (
  content_id uuid PRIMARY KEY REFERENCES iveki.content (id) ON DELETE CASCADE,
  target_content_id uuid NOT NULL REFERENCES iveki.content (id) ON DELETE CASCADE,
  marked_by uuid NOT NULL REFERENCES iveki.accounts (id) ON DELETE CASCADE,
  note text NOT NULL DEFAULT '' CHECK (char_length(note) <= 500),
  status text NOT NULL DEFAULT 'locked' CHECK (status IN ('locked', 'disputed')),
  dispute_note text NOT NULL DEFAULT '' CHECK (char_length(dispute_note) <= 1000),
  disputed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (content_id <> target_content_id)
);

CREATE INDEX question_duplicates_target_idx ON iveki.question_duplicates (target_content_id);
