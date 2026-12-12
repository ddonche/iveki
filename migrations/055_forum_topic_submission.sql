ALTER TABLE iveki.forum_topics ADD COLUMN submission_key text;

CREATE UNIQUE INDEX forum_topic_submission_idx ON iveki.forum_topics (submission_key)
  WHERE submission_key IS NOT NULL;
