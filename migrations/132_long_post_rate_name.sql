-- This rate pays for every kind of long post, and only one of those kinds is a blog post. The amount does not change.
UPDATE iveki.civic_work_rates
  SET label = 'Blog post, video, podcast episode, song or chapter published',
    description = 'Publishing a blog post, video, podcast episode, song or audiobook chapter.'
  WHERE work_type = 'blog_post' AND label = 'Blog post published';
