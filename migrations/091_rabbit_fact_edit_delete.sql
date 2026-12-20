-- The author of a Rabbit Hole fact can edit its text and delete it, like any other content.
INSERT INTO iveki.permissions (action, admits_members) VALUES ('rabbit.edit', true), ('rabbit.delete', true);
