ALTER TABLE iveki.posts
  ADD COLUMN quote_attribution text NOT NULL DEFAULT '' CHECK (char_length(quote_attribution) <= 160);

ALTER TABLE iveki.posts DROP CONSTRAINT posts_designation_check,
  ADD CONSTRAINT posts_designation_check CHECK (designation IN ('post', 'quote', 'question', 'issue', 'opinion', 'claim'));

ALTER TABLE iveki.forum_topics DROP CONSTRAINT forum_topics_designation_check,
  ADD CONSTRAINT forum_topics_designation_check CHECK (designation IN ('post', 'question', 'issue', 'opinion', 'claim'));
