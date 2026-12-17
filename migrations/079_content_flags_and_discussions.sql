-- Universal content flagging, educational moderator discussions, and 7-day fix window

CREATE TABLE IF NOT EXISTS iveki.content_flags (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  content_id uuid NOT NULL REFERENCES iveki.content (id) ON DELETE CASCADE,
  flagger_id uuid NOT NULL REFERENCES iveki.accounts (id) ON DELETE CASCADE,
  flag_class text NOT NULL CHECK (flag_class IN ('harm', 'housekeeping', 'accuracy', 'argument')),
  flag_code text NOT NULL CHECK (btrim(flag_code) <> ''),
  quote_text text NOT NULL DEFAULT '' CHECK (char_length(quote_text) <= 600),
  quote_key text NOT NULL DEFAULT '',
  note text NOT NULL DEFAULT '' CHECK (char_length(note) <= 1500),
  rep_penalty integer NOT NULL DEFAULT 0 CHECK (rep_penalty >= 0 AND rep_penalty <= 5),
  status text NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'pending_review', 'disputed', 'resolved', 'dismissed', 'actioned')),
  due_at timestamptz,
  fix_submitted_at timestamptz,
  fixed_by uuid REFERENCES iveki.accounts (id) ON DELETE SET NULL,
  disputed_at timestamptz,
  dispute_reason text NOT NULL DEFAULT '' CHECK (char_length(dispute_reason) <= 1500),
  penalty_applied_at timestamptz,
  penalty_refunded_at timestamptz,
  resolved_at timestamptz,
  resolved_by uuid REFERENCES iveki.accounts (id) ON DELETE SET NULL,
  resolution_note text NOT NULL DEFAULT '' CHECK (char_length(resolution_note) <= 1500),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Deduplicate active flags: duplicates on the same content + flag_code (+ quote_key for argument flags) never count twice
CREATE UNIQUE INDEX IF NOT EXISTS content_flags_active_dedup_idx
  ON iveki.content_flags (content_id, flag_code, quote_key)
  WHERE status IN ('open', 'pending_review', 'disputed');

CREATE INDEX IF NOT EXISTS content_flags_content_idx
  ON iveki.content_flags (content_id, created_at DESC);

CREATE INDEX IF NOT EXISTS content_flags_queue_idx
  ON iveki.content_flags (status, flag_class, created_at ASC)
  WHERE status IN ('open', 'pending_review', 'disputed');

CREATE INDEX IF NOT EXISTS content_flags_due_idx
  ON iveki.content_flags (due_at ASC)
  WHERE status = 'open' AND rep_penalty > 0 AND penalty_applied_at IS NULL AND due_at IS NOT NULL;

CREATE TABLE IF NOT EXISTS iveki.content_flag_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  content_id uuid NOT NULL REFERENCES iveki.content (id) ON DELETE CASCADE,
  flag_id uuid REFERENCES iveki.content_flags (id) ON DELETE SET NULL,
  author_id uuid REFERENCES iveki.accounts (id) ON DELETE SET NULL,
  kind text NOT NULL DEFAULT 'comment'
    CHECK (kind IN ('system_flag', 'comment', 'fix_submitted', 'dispute', 'resolution')),
  body text NOT NULL CHECK (char_length(btrim(body)) BETWEEN 1 AND 3000),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS content_flag_messages_content_idx
  ON iveki.content_flag_messages (content_id, created_at ASC);
