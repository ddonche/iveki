-- A podcast episode can say which season and episode it is. Both are optional, and other kinds of post leave them empty.
ALTER TABLE iveki.blog_posts ADD COLUMN season int CHECK (season BETWEEN 1 AND 9999);
ALTER TABLE iveki.blog_posts ADD COLUMN episode int CHECK (episode BETWEEN 1 AND 9999);
