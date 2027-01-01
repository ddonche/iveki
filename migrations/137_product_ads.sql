-- Small ads for our own products. One shows at a time at the bottom of a page's side column, and the footer links to all of them.
CREATE TABLE iveki.product_ads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 30),
  sentence text NOT NULL CHECK (char_length(sentence) BETWEEN 1 AND 60),
  link_label text NOT NULL CHECK (char_length(link_label) BETWEEN 1 AND 14),
  url text NOT NULL CHECK (url LIKE 'https://%' AND char_length(url) <= 500),
  -- An uploaded logo, or one of the logos in public/ads for the products that were here from the start.
  image_id uuid REFERENCES iveki.forum_images (id),
  starter_logo text CHECK (starter_logo IN ('vekke', 'holster', 'sheriff')),
  enabled boolean NOT NULL DEFAULT true,
  clicks bigint NOT NULL DEFAULT 0,
  position bigint GENERATED ALWAYS AS IDENTITY,
  CHECK (image_id IS NOT NULL OR starter_logo IS NOT NULL)
);
INSERT INTO iveki.product_ads (name, sentence, link_label, url, starter_logo) VALUES
  ('Vekke', 'An online strategy board game. Play in 5 to 10 minutes.', 'Play Vekke', 'https://vekke.net', 'vekke'),
  ('Holster', 'An app for your notes, files, lists and passwords.', 'Try Holster', 'https://holster.sheriffcloud.com', 'holster'),
  ('Sheriff Cloud', 'Make a website in your browser. We host it for you.', 'Make a site', 'https://sheriffcloud.com', 'sheriff');
