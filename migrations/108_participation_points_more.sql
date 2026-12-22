-- Points for creating a portal, publishing a blog post and adding to a notebook, and the Inoran Marks that go with them.
ALTER TABLE iveki.portals ADD COLUMN creation_points smallint NOT NULL DEFAULT 0 CHECK (creation_points >= 0);
ALTER TABLE iveki.notebook_items ADD COLUMN participation_points smallint NOT NULL DEFAULT 0 CHECK (participation_points >= 0);

-- Portals that already exist earn the same 10 points for their owner.
UPDATE iveki.portals SET creation_points = 10;

-- Published blog posts earn 1 point, as a social post does.
UPDATE iveki.content SET participation_points = 1 WHERE kind = 'blog' AND publication = 'published' AND participation_points = 0;

-- Items members added to their own notebooks earn 1 point. Copies made by forking a notebook, and the item the feed composer
-- files for a post its author already earned a point for, earn nothing.
UPDATE iveki.notebook_items i SET participation_points = 1
 WHERE NOT EXISTS (SELECT 1 FROM iveki.notebooks n WHERE n.id = i.notebook_id AND n.forked_from_id IS NOT NULL)
   AND NOT (i.item_type = 'post' AND EXISTS (SELECT 1 FROM iveki.content c WHERE c.id = i.target_id AND c.author_id = i.added_by));

CREATE INDEX portals_creation_points_idx ON iveki.portals (owner_id) INCLUDE (creation_points) WHERE creation_points > 0;
CREATE INDEX notebook_items_points_idx ON iveki.notebook_items (added_by) INCLUDE (participation_points) WHERE participation_points > 0;

-- 10 milli-Marks per point, the rate wiki infoboxes and Rabbit Hole facts already pay. Admins change these on the economy page.
INSERT INTO iveki.civic_work_rates (work_type, label, description, amount_milli, enabled) VALUES
  ('portal_create', 'Portal created', 'Creating a portal.', 100, true),
  ('blog_post', 'Blog post published', 'Publishing a blog post.', 10, true),
  ('notebook_item', 'Notebook item added', 'Adding a link, note or photo to a notebook.', 10, true)
ON CONFLICT (work_type) DO NOTHING;
