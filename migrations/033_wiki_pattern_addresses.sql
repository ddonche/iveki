ALTER TABLE iveki.wiki_patterns ADD COLUMN origin_slug text, ADD COLUMN slug text;
ALTER TABLE iveki.wiki_pattern_revisions
  ADD COLUMN field_help jsonb NOT NULL DEFAULT '[]'
  CHECK (jsonb_typeof(field_help) = 'array' AND jsonb_array_length(field_help) <= jsonb_array_length(fields));

DO $$
DECLARE
  pattern record;
  scope text;
  base text;
  candidate text;
  suffix integer;
BEGIN
  FOR pattern IN
    SELECT p.id, p.origin_name, portal.slug AS portal_slug, r.name
    FROM iveki.wiki_patterns p
    JOIN iveki.wiki_pattern_revisions r ON r.pattern_id = p.id AND r.revision = 1
    LEFT JOIN iveki.portals portal ON portal.id = p.portal_id
    ORDER BY portal.id IS NULL, p.id
  LOOP
    scope := COALESCE(pattern.portal_slug, 'archived-' || COALESCE(NULLIF(trim(both '-' from left(regexp_replace(lower(pattern.origin_name), '[^a-z0-9]+', '-', 'g'), 50)), ''), 'portal'));
    base := COALESCE(NULLIF(trim(both '-' from left(regexp_replace(lower(replace(pattern.name, '&', ' and ')), '[^a-z0-9]+', '-', 'g'), 68)), ''), 'pattern');
    IF base = 'new' OR base ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' THEN
      base := base || '-pattern';
    END IF;
    candidate := base;
    suffix := 1;
    WHILE EXISTS (SELECT 1 FROM iveki.wiki_patterns p WHERE p.origin_slug = scope AND p.slug = candidate) LOOP
      suffix := suffix + 1;
      candidate := base || '-' || suffix;
    END LOOP;
    UPDATE iveki.wiki_patterns SET origin_slug = scope, slug = candidate WHERE id = pattern.id;
  END LOOP;
END $$;

ALTER TABLE iveki.wiki_patterns
  ALTER COLUMN origin_slug SET NOT NULL,
  ALTER COLUMN slug SET NOT NULL,
  ADD UNIQUE (origin_slug, slug);
