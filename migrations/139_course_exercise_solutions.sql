-- Which exercises a member has solved. The exercise itself, with its answer, is part of the lesson's text.
CREATE TABLE iveki.course_exercise_solutions (
  lesson_id uuid NOT NULL REFERENCES iveki.course_lessons (id) ON DELETE CASCADE,
  account_id uuid NOT NULL REFERENCES iveki.accounts (id) ON DELETE CASCADE,
  exercise_id uuid NOT NULL,
  solved_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (lesson_id, account_id, exercise_id)
);
CREATE INDEX course_exercise_solutions_account_idx ON iveki.course_exercise_solutions (account_id);
