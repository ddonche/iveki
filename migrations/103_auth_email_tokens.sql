ALTER TABLE iveki.accounts
  ADD COLUMN IF NOT EXISTS email_verified_at timestamptz;

UPDATE iveki.accounts a
SET email_verified_at = a.created_at
WHERE a.email IS NOT NULL
  AND a.email_verified_at IS NULL
  AND EXISTS (SELECT 1 FROM iveki.identities i WHERE i.account_id = a.id);

CREATE INDEX IF NOT EXISTS accounts_email_lower_idx
  ON iveki.accounts (lower(email))
  WHERE email IS NOT NULL;

ALTER TABLE iveki.authorization_requests
  ADD COLUMN IF NOT EXISTS provider text NOT NULL DEFAULT 'oidc';

CREATE TABLE IF NOT EXISTS iveki.auth_tokens (
  token_hash text PRIMARY KEY,
  account_id uuid NOT NULL REFERENCES iveki.accounts (id) ON DELETE CASCADE,
  purpose text NOT NULL CHECK (purpose IN ('password_reset', 'email_verify')),
  email text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL
);

CREATE INDEX IF NOT EXISTS auth_tokens_account_purpose_idx
  ON iveki.auth_tokens (account_id, purpose);

CREATE INDEX IF NOT EXISTS auth_tokens_expires_idx
  ON iveki.auth_tokens (expires_at);
