CREATE TABLE iveki.portal_follows (
  account_id uuid NOT NULL REFERENCES iveki.accounts (id) ON DELETE CASCADE,
  portal_id uuid NOT NULL REFERENCES iveki.portals (id) ON DELETE CASCADE,
  PRIMARY KEY (account_id, portal_id)
);

CREATE INDEX portal_follows_portal_idx ON iveki.portal_follows (portal_id);
CREATE INDEX portals_owner_activity_idx ON iveki.portals (owner_id, created_at DESC, id DESC);

INSERT INTO iveki.permissions (action, admits_members) VALUES
  ('portal.follow', true), ('portal.unfollow', true);
