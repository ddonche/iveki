CREATE TABLE iveki.trivia_questions (
  content_id uuid PRIMARY KEY REFERENCES iveki.content (id) ON DELETE CASCADE,
  prompt text NOT NULL CHECK (char_length(prompt) BETWEEN 1 AND 500),
  choices text[] NOT NULL CHECK (cardinality(choices) = 4),
  correct_choice smallint NOT NULL CHECK (correct_choice BETWEEN 0 AND 3),
  image_id uuid REFERENCES iveki.forum_images (id) ON DELETE SET NULL,
  image_alt text NOT NULL DEFAULT '' CHECK (char_length(image_alt) <= 300),
  video_id text CHECK (video_id ~ '^[A-Za-z0-9_-]{11}$'),
  points integer NOT NULL DEFAULT 0 CHECK (points >= 0),
  submission_key uuid UNIQUE,
  seed_key text UNIQUE
);

CREATE TABLE iveki.trivia_attempts (
  question_id uuid NOT NULL REFERENCES iveki.trivia_questions (content_id) ON DELETE CASCADE,
  account_id uuid NOT NULL REFERENCES iveki.accounts (id) ON DELETE CASCADE,
  choice smallint NOT NULL CHECK (choice BETWEEN 0 AND 3),
  correct boolean NOT NULL,
  attempted_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (question_id, account_id)
);
CREATE INDEX trivia_attempts_player ON iveki.trivia_attempts (account_id);

INSERT INTO iveki.permissions (action, admits_members)
VALUES ('trivia.create', true), ('trivia.play', true);

INSERT INTO iveki.civic_work_rates (work_type, label, description, amount_milli, enabled)
VALUES ('trivia', 'Trivia question', 'Publishing a new four-choice trivia question.', 10, true);
