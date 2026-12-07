CREATE TABLE iveki.bank_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL CHECK (kind IN ('system', 'member')),
  system_code text UNIQUE CHECK (system_code IN ('mint', 'treasury')),
  owner_account_id uuid UNIQUE REFERENCES iveki.accounts (id) ON DELETE RESTRICT,
  balance_milli bigint NOT NULL DEFAULT 0,
  civic_payouts_paused boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((kind = 'system') = (system_code IS NOT NULL AND owner_account_id IS NULL)),
  CHECK ((kind = 'member') = (owner_account_id IS NOT NULL AND system_code IS NULL)),
  CHECK (system_code = 'mint' OR balance_milli >= 0)
);

CREATE TABLE iveki.bank_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL CHECK (kind IN ('genesis', 'issuance', 'civic_work', 'transfer', 'clawback', 'adjustment')),
  memo text NOT NULL DEFAULT '' CHECK (char_length(memo) <= 280),
  actor_account_id uuid REFERENCES iveki.accounts (id) ON DELETE SET NULL,
  reference_type text,
  reference_id uuid,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX bank_transactions_reference_unique
  ON iveki.bank_transactions (reference_type, reference_id)
  WHERE reference_id IS NOT NULL;
CREATE INDEX bank_transactions_kind_created ON iveki.bank_transactions (kind, created_at DESC);
CREATE INDEX bank_transactions_created ON iveki.bank_transactions (created_at DESC);

CREATE TABLE iveki.bank_entries (
  id bigserial PRIMARY KEY,
  transaction_id uuid NOT NULL REFERENCES iveki.bank_transactions (id) ON DELETE CASCADE,
  bank_account_id uuid NOT NULL REFERENCES iveki.bank_accounts (id) ON DELETE RESTRICT,
  amount_milli bigint NOT NULL CHECK (amount_milli <> 0),
  balance_after_milli bigint NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX bank_entries_account_recent ON iveki.bank_entries (bank_account_id, created_at DESC, id DESC);
CREATE INDEX bank_entries_transaction ON iveki.bank_entries (transaction_id);

CREATE TABLE iveki.civic_work_rates (
  work_type text PRIMARY KEY,
  label text NOT NULL,
  description text NOT NULL DEFAULT '',
  amount_milli bigint NOT NULL CHECK (amount_milli >= 0 AND amount_milli <= 1000000000),
  enabled boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid REFERENCES iveki.accounts (id) ON DELETE SET NULL
);

INSERT INTO iveki.civic_work_rates (work_type, label, description, amount_milli, enabled)
VALUES
  ('infobox', 'Wiki infobox field', 'Completing a missing infobox field via Wiki Contributions.', 10, true),
  ('intro', 'Wiki article introduction', 'Writing a short introduction (< 100 words) for a wanted or starter article.', 50, true),
  ('intro_long', 'Wiki article introduction (100+ words)', 'Writing a comprehensive 100+ word introduction via Wiki Contributions.', 100, true);

CREATE TABLE iveki.economy_policy (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  hourly_flag_milli bigint NOT NULL DEFAULT 1000 CHECK (hourly_flag_milli >= 0 AND hourly_flag_milli <= 100000000000),
  daily_flag_milli bigint NOT NULL DEFAULT 5000 CHECK (daily_flag_milli >= 0 AND daily_flag_milli <= 100000000000),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid REFERENCES iveki.accounts (id) ON DELETE SET NULL
);

INSERT INTO iveki.economy_policy (id, hourly_flag_milli, daily_flag_milli)
VALUES (true, 1000, 5000);

CREATE TABLE iveki.economy_review_flags (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES iveki.accounts (id) ON DELETE CASCADE,
  reason text NOT NULL,
  window_amount_milli bigint NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'cleared', 'actioned')),
  resolution_note text NOT NULL DEFAULT '' CHECK (char_length(resolution_note) <= 500),
  resolved_by uuid REFERENCES iveki.accounts (id) ON DELETE SET NULL,
  resolved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX economy_review_flags_open_account
  ON iveki.economy_review_flags (account_id)
  WHERE status = 'open';
CREATE INDEX economy_review_flags_status_created
  ON iveki.economy_review_flags (status, created_at DESC);

DO $$
DECLARE
  mint_id uuid;
  treasury_id uuid;
  treasury_bal bigint := 1000000000000;
  genesis_tx uuid;
  wc record;
  wage_milli bigint;
  member_bank_id uuid;
  member_bal bigint;
  pay_tx uuid;
BEGIN
  INSERT INTO iveki.bank_accounts (kind, system_code, balance_milli)
  VALUES ('system', 'mint', -1000000000000)
  RETURNING id INTO mint_id;

  INSERT INTO iveki.bank_accounts (kind, system_code, balance_milli)
  VALUES ('system', 'treasury', 1000000000000)
  RETURNING id INTO treasury_id;

  INSERT INTO iveki.bank_transactions (kind, memo, metadata)
  VALUES (
    'genesis',
    'Founding monetary supply of the Digital Republic of Inora (1,000,000,000.000 Inoran Marks).',
    jsonb_build_object('authorizedSupplyMilli', 1000000000000)
  )
  RETURNING id INTO genesis_tx;

  INSERT INTO iveki.bank_entries (transaction_id, bank_account_id, amount_milli, balance_after_milli)
  VALUES
    (genesis_tx, mint_id, -1000000000000, -1000000000000),
    (genesis_tx, treasury_id, 1000000000000, 1000000000000);

  -- Back-pay any already completed Wiki Contributions from the National Treasury.
  FOR wc IN
    SELECT c.id, c.account_id, c.mode, c.target_key, c.points, c.created_at,
           r.title AS article_title
    FROM iveki.wiki_contributions c
    LEFT JOIN iveki.wiki_article_revisions r
      ON r.content_id = c.content_id AND r.revision = c.revision
    WHERE c.action = 'submit'
    ORDER BY c.created_at ASC, c.id ASC
  LOOP
    wage_milli := CASE
      WHEN wc.mode = 'infobox' THEN 10
      WHEN wc.mode = 'intro' AND wc.points >= 10 THEN 100
      WHEN wc.mode = 'intro' THEN 50
      ELSE 0
    END;

    IF wage_milli <= 0 OR treasury_bal < wage_milli THEN
      CONTINUE;
    END IF;

    INSERT INTO iveki.bank_accounts (kind, owner_account_id, balance_milli)
    VALUES ('member', wc.account_id, 0)
    ON CONFLICT (owner_account_id) DO NOTHING;

    SELECT id, balance_milli
      INTO member_bank_id, member_bal
      FROM iveki.bank_accounts
     WHERE owner_account_id = wc.account_id
     FOR UPDATE;

    treasury_bal := treasury_bal - wage_milli;
    member_bal := member_bal + wage_milli;

    UPDATE iveki.bank_accounts SET balance_milli = treasury_bal WHERE id = treasury_id;
    UPDATE iveki.bank_accounts SET balance_milli = member_bal WHERE id = member_bank_id;

    INSERT INTO iveki.bank_transactions (kind, memo, actor_account_id, reference_type, reference_id, metadata, created_at)
    VALUES (
      'civic_work',
      CASE WHEN wc.mode = 'intro' THEN 'Wiki introduction' ELSE 'Wiki infobox field: ' || wc.target_key END,
      wc.account_id,
      'wiki_contribution',
      wc.id,
      jsonb_build_object(
        'mode', wc.mode,
        'targetKey', wc.target_key,
        'articleTitle', COALESCE(wc.article_title, ''),
        'backpay', true
      ),
      wc.created_at
    )
    RETURNING id INTO pay_tx;

    INSERT INTO iveki.bank_entries (transaction_id, bank_account_id, amount_milli, balance_after_milli, created_at)
    VALUES
      (pay_tx, treasury_id, -wage_milli, treasury_bal, wc.created_at),
      (pay_tx, member_bank_id, wage_milli, member_bal, wc.created_at);
  END LOOP;
END $$;
