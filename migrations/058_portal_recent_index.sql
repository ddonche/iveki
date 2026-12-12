-- Serve the newest member portals and their next pages in feed order.
CREATE INDEX portals_recent_members_idx ON iveki.portals (created_at DESC, id DESC)
WHERE NOT is_official;
