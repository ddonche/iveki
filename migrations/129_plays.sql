-- How many times each video has been watched. content_views remembers who was counted today, so replaying does not add more, and
-- src/plays.js clears it after two days. Members are kept by account and everyone else by a one-way code, never an address.
CREATE TABLE iveki.content_view_counts (
  content_id uuid PRIMARY KEY REFERENCES iveki.content (id) ON DELETE CASCADE,
  views bigint NOT NULL DEFAULT 0 CHECK (views >= 0)
);
CREATE TABLE iveki.content_views (
  content_id uuid NOT NULL REFERENCES iveki.content (id) ON DELETE CASCADE,
  viewer text NOT NULL,
  viewed_on date NOT NULL DEFAULT current_date,
  PRIMARY KEY (content_id, viewer, viewed_on)
);
CREATE INDEX content_views_day_idx ON iveki.content_views (viewed_on);

-- Where a member stopped in each chapter of an audiobook.
CREATE TABLE iveki.listening_progress (
  account_id uuid NOT NULL REFERENCES iveki.accounts (id) ON DELETE CASCADE,
  content_id uuid NOT NULL REFERENCES iveki.content (id) ON DELETE CASCADE,
  position_ms int NOT NULL CHECK (position_ms >= 0),
  finished boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (account_id, content_id)
);
CREATE INDEX listening_progress_content_idx ON iveki.listening_progress (content_id);

-- Who reads an audiobook, and whether a music release is an album or an EP.
ALTER TABLE iveki.series ADD COLUMN narrator text NOT NULL DEFAULT '' CHECK (char_length(narrator) <= 150);
ALTER TABLE iveki.series ADD COLUMN release_type text NOT NULL DEFAULT 'album' CHECK (release_type IN ('album', 'ep'));
