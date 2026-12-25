-- A broad, non-spoiling category for each question; the existing questions start as General Knowledge until someone recategorizes them.
ALTER TABLE iveki.trivia_questions
  ADD COLUMN category text NOT NULL DEFAULT 'general' CHECK (char_length(category) BETWEEN 1 AND 40),
  ADD COLUMN edited_at timestamptz;
CREATE INDEX trivia_questions_category ON iveki.trivia_questions (category, content_id);

-- Every correction keeps what the question said before it, who changed it and when.
CREATE TABLE iveki.trivia_edits (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  question_id uuid NOT NULL REFERENCES iveki.trivia_questions (content_id) ON DELETE CASCADE,
  editor_id uuid NOT NULL REFERENCES iveki.accounts (id),
  edited_at timestamptz NOT NULL DEFAULT now(),
  before jsonb NOT NULL,
  after jsonb NOT NULL
);
CREATE INDEX trivia_edits_question ON iveki.trivia_edits (question_id, id);

-- Authors correct their own questions. Anyone else needs this privilege, which no member has until it is granted or a threshold is set.
INSERT INTO iveki.permissions (action, admits_members) VALUES ('trivia.correct', false);
