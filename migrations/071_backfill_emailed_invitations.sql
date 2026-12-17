-- Retroactively link emailed invitations whose recipients already registered
-- (e.g. before OIDC preserved ?invite=CODE on /register) when emails match.
WITH matched AS (
  SELECT DISTINCT ON (a.id)
    i.id AS invitation_id,
    i.inviter_id,
    a.id AS account_id,
    a.created_at AS joined_at
  FROM iveki.invitations i
  JOIN iveki.accounts a
    ON a.email IS NOT NULL
   AND lower(a.email) = lower(i.recipient_email)
  WHERE i.accepted_by IS NULL
    AND i.revoked_at IS NULL
    AND i.recipient_email IS NOT NULL
    AND a.invited_by_account_id IS NULL
    AND a.id <> i.inviter_id
    AND NOT EXISTS (
      SELECT 1 FROM iveki.invitations existing
      WHERE existing.accepted_by = a.id
    )
  ORDER BY a.id, i.created_at DESC
),
updated_invites AS (
  UPDATE iveki.invitations i
  SET accepted_by = m.account_id,
      accepted_at = COALESCE(m.joined_at, now())
  FROM matched m
  WHERE i.id = m.invitation_id
  RETURNING i.id, i.inviter_id, i.accepted_by
),
updated_accounts AS (
  UPDATE iveki.accounts a
  SET invited_by_account_id = u.inviter_id
  FROM updated_invites u
  WHERE a.id = u.accepted_by
    AND a.invited_by_account_id IS NULL
  RETURNING a.id
)
INSERT INTO iveki.notifications (recipient_id, actor_id, invitation_id, invitation_event)
SELECT u.inviter_id, u.accepted_by, u.id, 'joined'
FROM updated_invites u
ON CONFLICT DO NOTHING;
