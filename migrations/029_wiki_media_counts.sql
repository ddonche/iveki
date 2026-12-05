ALTER TABLE iveki.wiki_article_revisions
  ADD COLUMN image_count integer CHECK (image_count >= 0),
  ADD COLUMN video_count integer CHECK (video_count >= 0),
  ADD CHECK ((image_count IS NULL) = (video_count IS NULL));
