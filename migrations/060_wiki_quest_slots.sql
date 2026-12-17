-- Indexed queue of open Wiki Quest slots (missing infobox fields, needed
-- introductions, and empty H2 outline sections) maintained via triggers so
-- Quests queries never scan or unpack JSONB across thousands of articles.

CREATE TABLE iveki.wiki_quest_slots (
  content_id uuid NOT NULL REFERENCES iveki.wiki_articles (content_id) ON DELETE CASCADE,
  mode text NOT NULL CHECK (mode IN ('infobox', 'intro', 'section')),
  target_key text NOT NULL,
  field_label text NOT NULL,
  sort_title text NOT NULL,
  priority smallint NOT NULL DEFAULT 0,
  slot_order integer NOT NULL DEFAULT 0,
  pattern_id uuid,
  pattern_revision integer,
  PRIMARY KEY (content_id, mode, target_key)
);

CREATE INDEX wiki_quest_slots_queue_idx
  ON iveki.wiki_quest_slots (mode, priority DESC, sort_title ASC, content_id ASC, slot_order ASC);

CREATE INDEX wiki_quest_slots_field_idx
  ON iveki.wiki_quest_slots (mode, target_key, priority DESC, sort_title ASC, content_id ASC, slot_order ASC);

CREATE FUNCTION iveki.refresh_wiki_quest_slots(target_content_id uuid) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
  art record;
  blocks jsonb;
BEGIN
  DELETE FROM iveki.wiki_quest_slots WHERE content_id = target_content_id;

  SELECT a.content_id, a.article_status, r.title, r.body, r.rich_body, r.infobox
  INTO art
  FROM iveki.wiki_articles a
  JOIN iveki.wiki_article_revisions r
    ON r.content_id = a.content_id AND r.revision = a.current_revision
  WHERE a.content_id = target_content_id;

  IF NOT FOUND THEN
    RETURN;
  END IF;

  -- 1. Introduction quest slot
  IF art.article_status = 'wanted'
     OR art.body LIKE 'Planned article for %'
     OR btrim(art.body) = '' THEN
    INSERT INTO iveki.wiki_quest_slots
      (content_id, mode, target_key, field_label, sort_title, priority, slot_order)
    VALUES
      (art.content_id, 'intro', 'intro', 'Introduction', lower(art.title),
       CASE WHEN art.infobox IS NOT NULL THEN 1 ELSE 0 END, 0)
    ON CONFLICT (content_id, mode, target_key) DO NOTHING;
  END IF;

  -- 2. Missing infobox field slots
  IF art.infobox IS NOT NULL THEN
    INSERT INTO iveki.wiki_quest_slots
      (content_id, mode, target_key, field_label, sort_title, priority, slot_order, pattern_id, pattern_revision)
    SELECT DISTINCT ON (lower(f.field_label))
      art.content_id,
      'infobox',
      lower(f.field_label),
      f.field_label,
      lower(art.title),
      0,
      (f.field_ord - 1)::int,
      pr.pattern_id,
      pr.revision
    FROM jsonb_array_elements(
      CASE WHEN art.infobox ? 'patterns' THEN art.infobox->'patterns' ELSE jsonb_build_array(art.infobox) END
    ) WITH ORDINALITY AS b(box, box_ord)
    JOIN iveki.wiki_pattern_revisions pr
      ON (b.box ? 'pattern')
     AND (b.box->'pattern'->>'id') IS NOT NULL
     AND (b.box->'pattern'->>'revision') IS NOT NULL
     AND pr.pattern_id = (b.box->'pattern'->>'id')::uuid
     AND pr.revision = (b.box->'pattern'->>'revision')::int
    CROSS JOIN LATERAL jsonb_array_elements_text(pr.fields) WITH ORDINALITY AS f(field_label, field_ord)
    WHERE btrim(f.field_label) <> ''
      AND lower(btrim(f.field_label)) <> 'name'
      AND NOT EXISTS (
        SELECT 1
        FROM jsonb_array_elements(COALESCE(b.box->'facts', '[]'::jsonb)) AS fact
        WHERE (fact->>'index')::int = (f.field_ord - 1)
          AND btrim(COALESCE(fact->>'value', '')) <> ''
      )
    ORDER BY lower(f.field_label), b.box_ord, f.field_ord
    ON CONFLICT (content_id, mode, target_key) DO NOTHING;
  END IF;

  -- 3. Empty H2 outline section slots
  IF art.rich_body IS NOT NULL AND jsonb_typeof(art.rich_body->'content') = 'array' THEN
    blocks := art.rich_body->'content';
    INSERT INTO iveki.wiki_quest_slots
      (content_id, mode, target_key, field_label, sort_title, priority, slot_order)
    SELECT DISTINCT ON (lower(sec.heading_label))
      art.content_id,
      'section',
      lower(sec.heading_label),
      sec.heading_label,
      lower(art.title),
      CASE WHEN art.article_status <> 'wanted' THEN 1 ELSE 0 END,
      sec.block_index
    FROM (
      SELECT
        (blk.ord - 1)::int AS block_index,
        btrim(COALESCE((
          SELECT string_agg(COALESCE(ch->>'text', ''), '')
          FROM jsonb_array_elements(COALESCE(blk.node->'content', '[]'::jsonb)) ch
        ), '')) AS heading_label
      FROM jsonb_array_elements(blocks) WITH ORDINALITY AS blk(node, ord)
      WHERE blk.node->>'type' = 'heading'
        AND COALESCE((blk.node->'attrs'->>'level')::int, 2) = 2
        AND (
          (blocks->(blk.ord::int)) IS NULL
          OR (blocks->(blk.ord::int)->>'type') = 'heading'
          OR (
            (blocks->(blk.ord::int)->>'type') = 'paragraph'
            AND jsonb_array_length(COALESCE(blocks->(blk.ord::int)->'content', '[]'::jsonb)) = 0
            AND (
              (blocks->(blk.ord::int + 1)) IS NULL
              OR (blocks->(blk.ord::int + 1)->>'type') = 'heading'
            )
          )
        )
    ) sec
    WHERE sec.heading_label <> ''
      AND lower(sec.heading_label) NOT IN (
        'introduction', 'references', 'see also', 'external links', 'notes', 'bibliography', 'further reading'
      )
    ORDER BY lower(sec.heading_label), sec.block_index
    ON CONFLICT (content_id, mode, target_key) DO NOTHING;
  END IF;
END;
$$;

-- One-time set-based backfill for all existing articles
INSERT INTO iveki.wiki_quest_slots
  (content_id, mode, target_key, field_label, sort_title, priority, slot_order)
SELECT
  a.content_id,
  'intro',
  'intro',
  'Introduction',
  lower(r.title),
  CASE WHEN r.infobox IS NOT NULL THEN 1 ELSE 0 END,
  0
FROM iveki.wiki_articles a
JOIN iveki.wiki_article_revisions r
  ON r.content_id = a.content_id AND r.revision = a.current_revision
WHERE a.article_status = 'wanted'
   OR r.body LIKE 'Planned article for %'
   OR btrim(r.body) = ''
ON CONFLICT (content_id, mode, target_key) DO NOTHING;

INSERT INTO iveki.wiki_quest_slots
  (content_id, mode, target_key, field_label, sort_title, priority, slot_order, pattern_id, pattern_revision)
SELECT DISTINCT ON (a.content_id, lower(f.field_label))
  a.content_id,
  'infobox',
  lower(f.field_label),
  f.field_label,
  lower(r.title),
  0,
  (f.field_ord - 1)::int,
  pr.pattern_id,
  pr.revision
FROM iveki.wiki_articles a
JOIN iveki.wiki_article_revisions r
  ON r.content_id = a.content_id AND r.revision = a.current_revision
CROSS JOIN LATERAL jsonb_array_elements(
  CASE WHEN r.infobox ? 'patterns' THEN r.infobox->'patterns' ELSE jsonb_build_array(r.infobox) END
) WITH ORDINALITY AS b(box, box_ord)
JOIN iveki.wiki_pattern_revisions pr
  ON (b.box ? 'pattern')
 AND (b.box->'pattern'->>'id') IS NOT NULL
 AND (b.box->'pattern'->>'revision') IS NOT NULL
 AND pr.pattern_id = (b.box->'pattern'->>'id')::uuid
 AND pr.revision = (b.box->'pattern'->>'revision')::int
CROSS JOIN LATERAL jsonb_array_elements_text(pr.fields) WITH ORDINALITY AS f(field_label, field_ord)
WHERE r.infobox IS NOT NULL
  AND btrim(f.field_label) <> ''
  AND lower(btrim(f.field_label)) <> 'name'
  AND NOT EXISTS (
    SELECT 1
    FROM jsonb_array_elements(COALESCE(b.box->'facts', '[]'::jsonb)) AS fact
    WHERE (fact->>'index')::int = (f.field_ord - 1)
      AND btrim(COALESCE(fact->>'value', '')) <> ''
  )
ORDER BY a.content_id, lower(f.field_label), b.box_ord, f.field_ord
ON CONFLICT (content_id, mode, target_key) DO NOTHING;

INSERT INTO iveki.wiki_quest_slots
  (content_id, mode, target_key, field_label, sort_title, priority, slot_order)
SELECT DISTINCT ON (sec.content_id, lower(sec.heading_label))
  sec.content_id,
  'section',
  lower(sec.heading_label),
  sec.heading_label,
  sec.sort_title,
  sec.priority,
  sec.block_index
FROM (
  SELECT
    a.content_id,
    lower(r.title) AS sort_title,
    CASE WHEN a.article_status <> 'wanted' THEN 1 ELSE 0 END AS priority,
    (blk.ord - 1)::int AS block_index,
    btrim(COALESCE((
      SELECT string_agg(COALESCE(ch->>'text', ''), '')
      FROM jsonb_array_elements(COALESCE(blk.node->'content', '[]'::jsonb)) ch
    ), '')) AS heading_label
  FROM iveki.wiki_articles a
  JOIN iveki.wiki_article_revisions r
    ON r.content_id = a.content_id AND r.revision = a.current_revision
  CROSS JOIN LATERAL jsonb_array_elements(r.rich_body->'content') WITH ORDINALITY AS blk(node, ord)
  WHERE r.rich_body IS NOT NULL
    AND jsonb_typeof(r.rich_body->'content') = 'array'
    AND blk.node->>'type' = 'heading'
    AND COALESCE((blk.node->'attrs'->>'level')::int, 2) = 2
    AND (
      ((r.rich_body->'content')->(blk.ord::int)) IS NULL
      OR ((r.rich_body->'content')->(blk.ord::int)->>'type') = 'heading'
      OR (
        ((r.rich_body->'content')->(blk.ord::int)->>'type') = 'paragraph'
        AND jsonb_array_length(COALESCE((r.rich_body->'content')->(blk.ord::int)->'content', '[]'::jsonb)) = 0
        AND (
          ((r.rich_body->'content')->(blk.ord::int + 1)) IS NULL
          OR ((r.rich_body->'content')->(blk.ord::int + 1)->>'type') = 'heading'
        )
      )
    )
) sec
WHERE sec.heading_label <> ''
  AND lower(sec.heading_label) NOT IN (
    'introduction', 'references', 'see also', 'external links', 'notes', 'bibliography', 'further reading'
  )
ORDER BY sec.content_id, lower(sec.heading_label), sec.block_index
ON CONFLICT (content_id, mode, target_key) DO NOTHING;

-- Triggers to keep wiki_quest_slots synchronized automatically on creation, seeding, editing, and Quests submissions
CREATE FUNCTION iveki.trg_wiki_revision_quest_slots() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM iveki.wiki_articles a
    WHERE a.content_id = NEW.content_id AND a.current_revision = NEW.revision
  ) THEN
    PERFORM iveki.refresh_wiki_quest_slots(NEW.content_id);
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER wiki_article_revisions_quest_slots
AFTER INSERT OR UPDATE OF title, body, rich_body, infobox ON iveki.wiki_article_revisions
FOR EACH ROW EXECUTE FUNCTION iveki.trg_wiki_revision_quest_slots();

CREATE FUNCTION iveki.trg_wiki_article_quest_slots() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM iveki.refresh_wiki_quest_slots(NEW.content_id);
  RETURN NEW;
END;
$$;

CREATE TRIGGER wiki_articles_quest_slots
AFTER UPDATE OF current_revision, article_status ON iveki.wiki_articles
FOR EACH ROW
WHEN (OLD.current_revision IS DISTINCT FROM NEW.current_revision OR OLD.article_status IS DISTINCT FROM NEW.article_status)
EXECUTE FUNCTION iveki.trg_wiki_article_quest_slots();

ANALYZE iveki.wiki_quest_slots;
