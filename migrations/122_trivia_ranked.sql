-- Ranked trivia: one fixed set of questions per day, one scored round per member per day.
CREATE TABLE iveki.trivia_challenges (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  day date NOT NULL UNIQUE,
  question_ids uuid[] NOT NULL CHECK (cardinality(question_ids) > 0),
  seconds smallint NOT NULL CHECK (seconds BETWEEN 3 AND 120),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE iveki.trivia_rounds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  challenge_id uuid NOT NULL REFERENCES iveki.trivia_challenges (id) ON DELETE CASCADE,
  account_id uuid NOT NULL REFERENCES iveki.accounts (id) ON DELETE CASCADE,
  -- A member who wrote one of the day's questions can play it but is left off the leaderboard.
  official boolean NOT NULL,
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  UNIQUE (challenge_id, account_id)
);
CREATE INDEX trivia_rounds_board ON iveki.trivia_rounds (challenge_id) WHERE official AND finished_at IS NOT NULL;

-- One row per question in a round, written when the server issues the question. A null choice is a timeout.
CREATE TABLE iveki.trivia_round_answers (
  round_id uuid NOT NULL REFERENCES iveki.trivia_rounds (id) ON DELETE CASCADE,
  position smallint NOT NULL,
  question_id uuid NOT NULL REFERENCES iveki.trivia_questions (content_id) ON DELETE CASCADE,
  issued_at timestamptz NOT NULL,
  deadline_at timestamptz NOT NULL,
  answered_at timestamptz,
  choice smallint CHECK (choice BETWEEN 0 AND 3),
  PRIMARY KEY (round_id, position)
);
