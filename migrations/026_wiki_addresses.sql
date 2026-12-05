ALTER TABLE iveki.wiki_articles ADD COLUMN address_scope text;
CREATE UNIQUE INDEX wiki_article_address ON iveki.wiki_articles (address_scope, slug);

-- The URL namespace survives portal deletion independently of the article's origin.
DO $$
DECLARE
  article record;
  candidate text;
  base text;
  suffix text;
  copy integer;
BEGIN
  FOR article IN
    SELECT a.content_id, a.slug, COALESCE(p.slug, '') AS scope
    FROM iveki.wiki_articles a
    JOIN iveki.content c ON c.id = a.content_id
    LEFT JOIN iveki.portals p ON p.id = a.origin_portal_id
    ORDER BY c.created_at, a.content_id
  LOOP
    base := article.slug;
    IF base IN ('articles', 'categories', 'category', 'local', 'new', 'patterns') THEN
      base := base || '-article';
    END IF;
    candidate := base;
    copy := 2;
    WHILE EXISTS (SELECT 1 FROM iveki.wiki_articles WHERE address_scope = article.scope AND slug = candidate) LOOP
      suffix := '-' || copy;
      candidate := rtrim(left(base, 80 - length(suffix)), '-') || suffix;
      copy := copy + 1;
    END LOOP;
    UPDATE iveki.wiki_articles
    SET address_scope = article.scope, slug = candidate
    WHERE content_id = article.content_id;
  END LOOP;
END $$;

ALTER TABLE iveki.wiki_articles ALTER COLUMN address_scope SET NOT NULL;
