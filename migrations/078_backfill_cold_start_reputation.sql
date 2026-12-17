-- Retroactively award cold-start quality reputation for existing substantive Wiki articles,
-- cited posts/topics (1 per ISO week), and peer public Notebook saves.
-- Strictly idempotent via (account_id, source_key) and respects the 15-rep cap on auto:% events.

-- 1. Peer public Notebook saves (uncapped, +1 rep per unique public content item saved by someone else)
INSERT INTO iveki.reputation_events (account_id, source_key, amount, reason)
SELECT DISTINCT ON (c.author_id, c.id)
  c.author_id,
  'notebook-save:' || c.id::text,
  1,
  'Contribution curated in a public Notebook'
FROM iveki.notebook_items ni
JOIN iveki.notebooks nb ON nb.id = ni.notebook_id AND nb.visibility = 'public'
JOIN iveki.content c ON c.id = ni.target_id
WHERE ni.target_id IS NOT NULL
  AND c.publication = 'published'
  AND c.visibility = 'public'
  AND c.moderation = 'visible'
  AND c.kind IN ('post', 'topic', 'article', 'reply')
  AND c.author_id <> ni.added_by
ORDER BY c.author_id, c.id, ni.created_at ASC
ON CONFLICT (account_id, source_key) DO NOTHING;

-- 2. Automated structural quality rep (capped at 15 total auto:% rep per account)
WITH wiki_candidates AS (
  SELECT
    c.author_id AS account_id,
    'auto:wiki:substantive:' || a.content_id::text AS source_key,
    'Published a substantive Wiki article'::text AS reason,
    c.created_at
  FROM iveki.wiki_articles a
  JOIN iveki.content c ON c.id = a.content_id
  JOIN iveki.wiki_article_revisions r
    ON r.content_id = a.content_id AND r.revision = a.current_revision
  WHERE a.article_status <> 'wanted'
    AND c.publication = 'published'
    AND c.visibility = 'public'
    AND c.moderation = 'visible'
    AND char_length(btrim(r.body)) >= 400
    AND (
      (r.rich_body IS NOT NULL AND jsonb_typeof(r.rich_body->'content') = 'array' AND (
        SELECT count(*)
        FROM jsonb_array_elements(r.rich_body->'content') AS elem
        WHERE elem->>'type' = 'heading'
      ) >= 2)
      OR (SELECT count(*) FROM regexp_matches(r.body, '(^|\n)#{1,4}\s+\S', 'g')) >= 2
      OR (jsonb_typeof(r.citations->'sources') = 'array' AND jsonb_array_length(r.citations->'sources') >= 1)
      OR (
        r.infobox IS NOT NULL AND (
          (jsonb_typeof(r.infobox->'patterns') = 'array' AND jsonb_array_length(r.infobox->'patterns') >= 1)
          OR (jsonb_typeof(r.infobox->'facts') = 'array' AND jsonb_array_length(r.infobox->'facts') >= 2)
        )
      )
    )
),
sourced_raw AS (
  SELECT
    c.author_id AS account_id,
    to_char(c.created_at AT TIME ZONE 'UTC', 'IYYY-"W"IW') AS iso_week,
    c.created_at
  FROM iveki.posts p
  JOIN iveki.content c ON c.id = p.content_id
  WHERE c.publication = 'published'
    AND c.visibility = 'public'
    AND c.moderation = 'visible'
    AND char_length(btrim(p.body)) >= 120
    AND jsonb_typeof(p.citations->'sources') = 'array'
    AND jsonb_array_length(p.citations->'sources') >= 1
  UNION ALL
  SELECT
    c.author_id AS account_id,
    to_char(c.created_at AT TIME ZONE 'UTC', 'IYYY-"W"IW') AS iso_week,
    c.created_at
  FROM iveki.forum_topics t
  JOIN iveki.content c ON c.id = t.content_id
  WHERE c.publication = 'published'
    AND c.visibility = 'public'
    AND c.moderation = 'visible'
    AND char_length(btrim(t.body)) >= 120
    AND jsonb_typeof(t.citations->'sources') = 'array'
    AND jsonb_array_length(t.citations->'sources') >= 1
),
sourced_candidates AS (
  SELECT
    account_id,
    'auto:sourced:' || iso_week AS source_key,
    'Published a cited contribution'::text AS reason,
    min(created_at) AS created_at
  FROM sourced_raw
  GROUP BY account_id, iso_week
),
all_auto AS (
  SELECT account_id, source_key, reason, created_at FROM wiki_candidates
  UNION ALL
  SELECT account_id, source_key, reason, created_at FROM sourced_candidates
),
existing_auto AS (
  SELECT account_id, COALESCE(sum(amount), 0)::int AS used
  FROM iveki.reputation_events
  WHERE source_key LIKE 'auto:%'
  GROUP BY account_id
),
uncredited AS (
  SELECT
    cand.account_id,
    cand.source_key,
    cand.reason,
    COALESCE(ex.used, 0) AS already_used,
    row_number() OVER (PARTITION BY cand.account_id ORDER BY cand.created_at ASC, cand.source_key ASC) AS rn
  FROM all_auto cand
  LEFT JOIN existing_auto ex ON ex.account_id = cand.account_id
  WHERE NOT EXISTS (
    SELECT 1 FROM iveki.reputation_events ev
    WHERE ev.account_id = cand.account_id AND ev.source_key = cand.source_key
  )
)
INSERT INTO iveki.reputation_events (account_id, source_key, amount, reason)
SELECT account_id, source_key, 1, reason
FROM uncredited
WHERE already_used + rn <= 15
ON CONFLICT (account_id, source_key) DO NOTHING;
