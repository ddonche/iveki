DO $$
DECLARE
  rec record;
  removed_indices integer[];
  new_fields jsonb;
  new_help jsonb;
  help_len integer;
  art record;
  updated_infobox jsonb;
  boxes jsonb;
  new_boxes jsonb;
  box jsonb;
  box_pattern_id uuid;
  box_pattern_rev integer;
  box_removed integer[];
  new_facts jsonb;
  fact jsonb;
  old_idx integer;
  shift_by integer;
  rem_idx integer;
  changed boolean;
BEGIN
  CREATE TEMP TABLE _iveki_removed_name_patterns (
    pattern_id uuid NOT NULL,
    revision integer NOT NULL,
    removed_indices integer[] NOT NULL,
    PRIMARY KEY (pattern_id, revision)
  ) ON COMMIT DROP;

  FOR rec IN
    SELECT pattern_id, revision, fields, field_help
    FROM iveki.wiki_pattern_revisions
    WHERE EXISTS (
      SELECT 1 FROM jsonb_array_elements_text(fields) AS f(label)
      WHERE lower(btrim(f.label)) = 'name'
    )
    AND EXISTS (
      SELECT 1 FROM jsonb_array_elements_text(fields) AS f(label)
      WHERE lower(btrim(f.label)) <> 'name'
    )
  LOOP
    SELECT array_agg((ord - 1)::int ORDER BY ord)
      INTO removed_indices
      FROM jsonb_array_elements_text(rec.fields) WITH ORDINALITY AS f(label, ord)
      WHERE lower(btrim(f.label)) = 'name';

    SELECT COALESCE(jsonb_agg(to_jsonb(f.label) ORDER BY f.ord), '[]'::jsonb)
      INTO new_fields
      FROM jsonb_array_elements_text(rec.fields) WITH ORDINALITY AS f(label, ord)
      WHERE lower(btrim(f.label)) <> 'name';

    help_len := CASE WHEN jsonb_typeof(rec.field_help) = 'array' THEN jsonb_array_length(rec.field_help) ELSE 0 END;
    IF help_len > 0 THEN
      SELECT COALESCE(jsonb_agg(rec.field_help->((f.ord - 1)::int) ORDER BY f.ord), '[]'::jsonb)
        INTO new_help
        FROM jsonb_array_elements_text(rec.fields) WITH ORDINALITY AS f(label, ord)
        WHERE lower(btrim(f.label)) <> 'name'
          AND f.ord <= help_len;
    ELSE
      new_help := '[]'::jsonb;
    END IF;

    INSERT INTO _iveki_removed_name_patterns (pattern_id, revision, removed_indices)
    VALUES (rec.pattern_id, rec.revision, removed_indices);

    UPDATE iveki.wiki_pattern_revisions
       SET fields = new_fields,
           field_help = new_help
     WHERE pattern_id = rec.pattern_id
       AND revision = rec.revision;
  END LOOP;

  FOR art IN
    SELECT content_id, revision, infobox
    FROM iveki.wiki_article_revisions
    WHERE infobox IS NOT NULL
  LOOP
    changed := false;
    IF art.infobox ? 'patterns' AND jsonb_typeof(art.infobox->'patterns') = 'array' THEN
      boxes := art.infobox->'patterns';
    ELSE
      boxes := jsonb_build_array(art.infobox);
    END IF;

    new_boxes := '[]'::jsonb;
    FOR box IN SELECT value FROM jsonb_array_elements(boxes)
    LOOP
      box_removed := NULL;
      IF box ? 'pattern'
         AND (box->'pattern'->>'id') ~ '^[0-9a-fA-F-]{36}$'
         AND (box->'pattern'->>'revision') ~ '^[0-9]+$'
      THEN
        box_pattern_id := (box->'pattern'->>'id')::uuid;
        box_pattern_rev := (box->'pattern'->>'revision')::int;
        SELECT rnp.removed_indices
          INTO box_removed
          FROM _iveki_removed_name_patterns rnp
         WHERE rnp.pattern_id = box_pattern_id
           AND rnp.revision = box_pattern_rev;
      END IF;

      IF jsonb_typeof(box->'facts') = 'array' THEN
        new_facts := '[]'::jsonb;
        FOR fact IN SELECT value FROM jsonb_array_elements(box->'facts')
        LOOP
          old_idx := CASE
            WHEN fact ? 'index' AND (fact->>'index') ~ '^[0-9]+$' THEN (fact->>'index')::int
            ELSE NULL
          END;

          IF lower(btrim(COALESCE(fact->>'label', ''))) = 'name'
             OR (box_removed IS NOT NULL AND old_idx IS NOT NULL AND old_idx = ANY(box_removed))
          THEN
            changed := true;
            CONTINUE;
          END IF;

          IF box_removed IS NOT NULL AND old_idx IS NOT NULL THEN
            shift_by := 0;
            FOREACH rem_idx IN ARRAY box_removed LOOP
              IF rem_idx < old_idx THEN
                shift_by := shift_by + 1;
              END IF;
            END LOOP;
            IF shift_by > 0 THEN
              fact := jsonb_set(fact, '{index}', to_jsonb(old_idx - shift_by));
              changed := true;
            END IF;
          END IF;

          new_facts := new_facts || jsonb_build_array(fact);
        END LOOP;
        box := jsonb_set(box, '{facts}', new_facts);
      END IF;

      new_boxes := new_boxes || jsonb_build_array(box);
    END LOOP;

    IF changed THEN
      IF art.infobox ? 'patterns' THEN
        updated_infobox := jsonb_set(art.infobox, '{patterns}', new_boxes);
      ELSE
        updated_infobox := new_boxes->0;
      END IF;
      UPDATE iveki.wiki_article_revisions
         SET infobox = updated_infobox
       WHERE content_id = art.content_id
         AND revision = art.revision;
    END IF;
  END LOOP;

  DELETE FROM iveki.wiki_contribution_field_states
   WHERE mode = 'infobox' AND target_key = 'name';

  DELETE FROM iveki.wiki_contribution_skips
   WHERE mode = 'infobox' AND target_key = 'name';
END $$;
