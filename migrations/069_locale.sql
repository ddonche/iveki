ALTER TABLE iveki.accounts
  ADD COLUMN IF NOT EXISTS locale text NOT NULL DEFAULT 'en';
