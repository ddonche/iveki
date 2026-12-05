ALTER TABLE iveki.portals
  DROP CONSTRAINT portals_accent_check,
  ADD CONSTRAINT portals_accent_check CHECK (
    accent IN ('red', 'rose', 'pink', 'orange', 'amber', 'gold', 'yellow', 'lime', 'green', 'emerald',
      'teal', 'cyan', 'sky', 'blue', 'navy', 'indigo', 'violet', 'purple', 'slate', 'brown')
    OR accent ~ '^#[0-9a-f]{6}$'
  ),
  ADD COLUMN portal_type text CHECK (portal_type IN ('community', 'creator-run'));
