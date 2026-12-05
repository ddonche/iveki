CREATE TABLE iveki.forum_sections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  portal_id uuid NOT NULL REFERENCES iveki.portals (id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 80),
  position integer NOT NULL CHECK (position >= 0),
  UNIQUE (portal_id, id),
  UNIQUE (portal_id, position)
);

CREATE UNIQUE INDEX forum_section_name_idx ON iveki.forum_sections (portal_id, lower(name));

ALTER TABLE iveki.forum_categories ADD COLUMN section_id uuid,
  ADD FOREIGN KEY (portal_id, section_id) REFERENCES iveki.forum_sections (portal_id, id) ON DELETE SET NULL (section_id);

CREATE INDEX forum_category_section_idx ON iveki.forum_categories (portal_id, section_id, position);
