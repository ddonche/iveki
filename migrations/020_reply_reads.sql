CREATE TABLE iveki.reply_reads (
  account_id uuid NOT NULL REFERENCES iveki.accounts (id) ON DELETE CASCADE,
  reply_id uuid NOT NULL REFERENCES iveki.replies (content_id) ON DELETE CASCADE,
  PRIMARY KEY (account_id, reply_id)
);

CREATE INDEX reply_reads_reply_idx ON iveki.reply_reads (reply_id);
