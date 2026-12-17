CREATE TABLE iveki.wiki_sidebar_menus (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  portal_id uuid NOT NULL REFERENCES iveki.portals(id) ON DELETE CASCADE,
  slug text NOT NULL CHECK (char_length(slug) BETWEEN 1 AND 80),
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 80),
  placement text NOT NULL DEFAULT 'left' CHECK (placement IN ('left', 'right')),
  is_default boolean NOT NULL DEFAULT false,
  sections_collapsed boolean NOT NULL DEFAULT false,
  show_prev_next boolean NOT NULL DEFAULT true,
  definition text NOT NULL DEFAULT '',
  created_by uuid REFERENCES iveki.accounts(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (portal_id, slug)
);

CREATE UNIQUE INDEX wiki_sidebar_menus_default_idx
  ON iveki.wiki_sidebar_menus (portal_id) WHERE is_default;

CREATE INDEX wiki_sidebar_menus_portal_idx
  ON iveki.wiki_sidebar_menus (portal_id, name);

ALTER TABLE iveki.wiki_categories
  ADD COLUMN sidebar_menu_mode text NOT NULL DEFAULT 'inherit'
    CHECK (sidebar_menu_mode IN ('inherit', 'none', 'menu')),
  ADD COLUMN sidebar_menu_id uuid
    REFERENCES iveki.wiki_sidebar_menus(id) ON DELETE SET NULL;

ALTER TABLE iveki.wiki_portal_articles
  ADD COLUMN sidebar_menu_mode text NOT NULL DEFAULT 'inherit'
    CHECK (sidebar_menu_mode IN ('inherit', 'none', 'menu')),
  ADD COLUMN sidebar_menu_id uuid
    REFERENCES iveki.wiki_sidebar_menus(id) ON DELETE SET NULL;
