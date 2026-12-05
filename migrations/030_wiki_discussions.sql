ALTER TABLE iveki.posts DROP CONSTRAINT posts_designation_check,
  ADD CONSTRAINT posts_designation_check CHECK (designation IN ('opinion', 'claim', 'question', 'issue')),
  ADD COLUMN title text CHECK (char_length(title) BETWEEN 1 AND 150);

ALTER TABLE iveki.forum_topics DROP CONSTRAINT forum_topics_designation_check,
  ADD CONSTRAINT forum_topics_designation_check CHECK (designation IN ('opinion', 'claim', 'question', 'issue'));

ALTER TABLE iveki.content ADD COLUMN parent_article_id uuid REFERENCES iveki.wiki_articles (content_id),
  ADD CONSTRAINT article_thread_is_post CHECK (parent_article_id IS NULL OR kind = 'post');
CREATE INDEX content_article_threads_idx ON iveki.content (parent_article_id, created_at DESC, id DESC)
  WHERE parent_article_id IS NOT NULL;

CREATE TABLE iveki.issue_resolutions (
  content_id uuid PRIMARY KEY REFERENCES iveki.content (id) ON DELETE CASCADE,
  note text NOT NULL DEFAULT '' CHECK (char_length(note) <= 1000),
  resolved_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO iveki.permissions (action, admits_members) VALUES ('issue.resolve', true);
