-- Every portal forum has at least one category, so posting works before the owner has set the forum up.
INSERT INTO iveki.forum_categories (portal_id, slug, name, accent, position)
SELECT p.id, 'general', 'General', p.accent, 0
FROM iveki.portals p
WHERE NOT EXISTS (SELECT 1 FROM iveki.forum_categories c WHERE c.portal_id = p.id);
