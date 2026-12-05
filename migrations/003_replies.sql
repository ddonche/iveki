CREATE TABLE iveki.replies (
  content_id uuid PRIMARY KEY,
  kind text GENERATED ALWAYS AS ('reply'::text) STORED,
  discussion_id uuid NOT NULL REFERENCES iveki.content (id),
  parent_id uuid,
  body text NOT NULL CHECK (char_length(btrim(body)) BETWEEN 1 AND 5000),
  UNIQUE (discussion_id, content_id),
  FOREIGN KEY (content_id, kind) REFERENCES iveki.content (id, kind) ON DELETE CASCADE,
  FOREIGN KEY (discussion_id, parent_id) REFERENCES iveki.replies (discussion_id, content_id),
  CHECK (parent_id <> content_id),
  CHECK (discussion_id <> content_id)
);

CREATE INDEX replies_parent_idx ON iveki.replies (discussion_id, parent_id);

INSERT INTO iveki.permissions (action, admits_members) VALUES ('discussion.reply', true);
