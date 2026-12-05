ALTER TABLE iveki.posts DROP CONSTRAINT posts_designation_check,
  ADD CONSTRAINT posts_designation_check CHECK (designation IN ('opinion', 'claim', 'question'));

ALTER TABLE iveki.forum_topics ADD COLUMN designation text CHECK (designation IN ('opinion', 'claim', 'question'));

CREATE TABLE iveki.answer_marks (
  reply_id uuid NOT NULL REFERENCES iveki.replies (content_id) ON DELETE CASCADE,
  account_id uuid NOT NULL REFERENCES iveki.accounts (id) ON DELETE CASCADE,
  PRIMARY KEY (reply_id, account_id)
);

INSERT INTO iveki.permissions (action) VALUES ('answer.mark');
