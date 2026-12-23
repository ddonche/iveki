-- Every member has one permanent referral code, printed in their QR code and link. It can be used by any number of people;
-- each person who joins with it gets their own invitation row (via_referral), so the usual rewards and achievements apply.
ALTER TABLE iveki.accounts ADD COLUMN referral_code text NOT NULL
  DEFAULT 'REF-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10));
CREATE UNIQUE INDEX accounts_referral_code ON iveki.accounts (referral_code);
ALTER TABLE iveki.invitations ADD COLUMN via_referral boolean NOT NULL DEFAULT false;
