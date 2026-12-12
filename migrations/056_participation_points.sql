ALTER TABLE iveki.content
  ADD COLUMN participation_points smallint NOT NULL DEFAULT 0 CHECK (participation_points >= 0);

CREATE INDEX content_participation_points_author_idx ON iveki.content (author_id)
  INCLUDE (participation_points) WHERE participation_points > 0;
