-- Official portals are set up by the platform, not created by a member, so owning one earns no points.
UPDATE iveki.portals SET creation_points = 0 WHERE is_official;
