INSERT INTO iveki.wiki_categories (slug, name)
VALUES ('people-and-biography', 'People & Biography')
ON CONFLICT DO NOTHING;

INSERT INTO iveki.wiki_categories (parent_id, slug, name)
SELECT parent.id, child.slug, child.name
FROM (VALUES
  ('people-and-biography', 'historical-figures', 'Historical figures'),
  ('people-and-biography', 'scientists-and-inventors', 'Scientists and inventors'),
  ('people-and-biography', 'artists-and-writers', 'Artists and writers'),
  ('people-and-biography', 'performers-and-filmmakers', 'Performers and filmmakers'),
  ('people-and-biography', 'athletes-and-martial-artists', 'Athletes and martial artists'),
  ('people-and-biography', 'leaders-and-public-figures', 'Leaders and public figures'),
  ('people-and-biography', 'philosophers-and-thinkers', 'Philosophers and thinkers'),
  ('people-and-biography', 'entrepreneurs-and-innovators', 'Entrepreneurs and innovators'),
  ('people-and-biography', 'explorers-and-pioneers', 'Explorers and pioneers'),
  ('language-literature-and-writing', 'worldbuilding-and-lore', 'Worldbuilding and lore')
) AS child(parent_slug, slug, name)
JOIN iveki.wiki_categories parent ON parent.slug = child.parent_slug AND parent.portal_id IS NULL
ON CONFLICT DO NOTHING;
