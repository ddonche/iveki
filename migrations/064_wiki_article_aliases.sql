-- Article aliases (scope-local redirects + automatic disambiguation when shared)
-- and optional portal wiki contributor guidelines.

CREATE TABLE iveki.wiki_article_aliases (
  content_id uuid NOT NULL REFERENCES iveki.wiki_articles (content_id) ON DELETE CASCADE,
  address_scope text NOT NULL DEFAULT '',
  alias_slug text NOT NULL,
  alias_title text NOT NULL CHECK (char_length(alias_title) BETWEEN 1 AND 150),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (content_id, alias_slug)
);

CREATE INDEX wiki_article_aliases_lookup_idx
  ON iveki.wiki_article_aliases (address_scope, alias_slug);

ALTER TABLE iveki.portals
  ADD COLUMN wiki_guidelines text NOT NULL DEFAULT '' CHECK (char_length(wiki_guidelines) <= 4000);
