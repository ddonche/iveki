ALTER TABLE iveki.accounts
  ADD COLUMN is_system boolean NOT NULL DEFAULT false;

ALTER TABLE iveki.portals
  ADD COLUMN is_official boolean NOT NULL DEFAULT false,
  ADD COLUMN official_category_slug text;

CREATE INDEX portals_official_idx ON iveki.portals (is_official, slug);

-- Dedicated Iveki steward account for official topic portals (no password or OIDC identity)
INSERT INTO iveki.accounts (id, is_system)
VALUES ('00000000-0000-4000-8000-000000000001', true)
ON CONFLICT (id) DO UPDATE SET is_system = true;

INSERT INTO iveki.profiles (account_id, display_name, bio, default_avatar)
VALUES (
  '00000000-0000-4000-8000-000000000001',
  'Iveki',
  'Official steward account for Iveki’s topic portals.',
  '01-solar.png'
)
ON CONFLICT (account_id) DO NOTHING;

INSERT INTO iveki.usernames (username, account_id, is_current)
VALUES ('iveki', '00000000-0000-4000-8000-000000000001', true)
ON CONFLICT DO NOTHING;

-- 20 Official Iveki Topic Portals matching the 20 main Wiki knowledge domains
INSERT INTO iveki.portals (owner_id, slug, name, description, welcome, accent, portal_type, wiki_enabled, is_official, official_category_slug)
SELECT
  '00000000-0000-4000-8000-000000000001'::uuid,
  seed.slug,
  seed.name,
  seed.description,
  seed.welcome,
  seed.accent,
  'community',
  true,
  true,
  seed.category_slug
FROM (VALUES
  ('art', 'Art, Design & Architecture', 'art-design-and-architecture', 'pink',
    'Visual arts, graphic and industrial design, architecture, crafts, and art history.',
    'Welcome to Art, Design & Architecture — discuss creative movements, critique design principles, and build reference articles together.'),
  ('computing', 'Computing & Information', 'computing-and-information', 'blue',
    'Computer science, software engineering, systems, AI, cybersecurity, and information theory.',
    'Welcome to Computing & Information — share questions, technical deep dives, and collaborative Wiki articles across computing.'),
  ('earth', 'Earth, Environment & Agriculture', 'earth-environment-and-agriculture', 'green',
    'Geology, climate, ecology, conservation, forestry, and agriculture.',
    'Welcome to Earth, Environment & Agriculture — explore earth sciences, ecosystems, and sustainable stewardship.'),
  ('economics', 'Economics, Business & Work', 'economics-business-and-work', 'amber',
    'Economics, finance, markets, entrepreneurship, management, and labor.',
    'Welcome to Economics, Business & Work — discuss economic models, markets, organizations, and practical business knowledge.'),
  ('education', 'Education & Learning', 'education-and-learning', 'violet',
    'Pedagogy, curricula, self-study, schools, universities, and how people learn.',
    'Welcome to Education & Learning — share teaching methods, study strategies, and educational reference material.'),
  ('engineering', 'Engineering, Industry & Infrastructure', 'engineering-industry-and-infrastructure', 'slate',
    'Mechanical, electrical, civil, chemical, and aerospace engineering, manufacturing, and energy.',
    'Welcome to Engineering, Industry & Infrastructure — discuss how the physical world is designed, built, and maintained.'),
  ('everyday-life', 'Everyday Life & Practical Skills', 'everyday-life-and-practical-skills', 'orange',
    'Cooking, home repair, personal finance, gardening, and practical skills for daily life.',
    'Welcome to Everyday Life & Practical Skills — trade hands-on guides, how-tos, and practical reference articles.'),
  ('geography', 'Geography & Places', 'geography-and-places', 'teal',
    'Continents, countries, cities, physical and human geography, maps, and travel.',
    'Welcome to Geography & Places — explore regions, cartography, cultures of place, and geographic reference guides.'),
  ('health', 'Health, Medicine & Psychology', 'health-medicine-and-psychology', 'rose',
    'Medicine, public health, nutrition, fitness, mental health, and psychology.',
    'Welcome to Health, Medicine & Psychology — discuss health science, psychology, and evidence-based reference articles.'),
  ('history', 'History & Archaeology', 'history-and-archaeology', 'brown',
    'Prehistory, ancient civilizations, modern history, military history, archaeology, and historiography.',
    'Welcome to History & Archaeology — examine primary sources, historical eras, and archaeological discoveries.'),
  ('literature', 'Language, Literature & Writing', 'language-literature-and-writing', 'purple',
    'Linguistics, world languages, classic and modern literature, writing craft, and worldbuilding.',
    'Welcome to Language, Literature & Writing — discuss languages, books, storytelling craft, and literary history.'),
  ('life-sciences', 'Life Sciences', 'life-sciences', 'emerald',
    'Biology, genetics, evolution, botany, zoology, microbiology, and neuroscience.',
    'Welcome to Life Sciences — explore living systems from molecular biology to ecosystems.'),
  ('mathematics', 'Mathematics & Statistics', 'mathematics-and-statistics', 'cyan',
    'Pure and applied mathematics, logic, probability, statistics, and mathematical history.',
    'Welcome to Mathematics & Statistics — work through proofs, intuition, statistical reasoning, and mathematical topics.'),
  ('music', 'Music, Performance & Media', 'music-performance-and-media', 'red',
    'Music theory, instruments, film, theater, broadcasting, and digital media.',
    'Welcome to Music, Performance & Media — discuss music, cinema, performing arts, and media history.'),
  ('biography', 'People & Biography', 'people-and-biography', 'sky',
    'Historical figures, scientists, artists, athletes, thinkers, leaders, and pioneers.',
    'Welcome to People & Biography — document notable lives, achievements, and historical impact.'),
  ('philosophy', 'Philosophy, Religion & Belief', 'philosophy-religion-and-belief', 'indigo',
    'Ethics, metaphysics, logic, epistemology, comparative religion, and worldviews.',
    'Welcome to Philosophy, Religion & Belief — engage in thoughtful, good-faith inquiry across philosophical and religious traditions.'),
  ('physical-sciences', 'Physical & Space Sciences', 'physical-and-space-sciences', 'blue',
    'Physics, chemistry, astronomy, astrophysics, and space exploration.',
    'Welcome to Physical & Space Sciences — explore matter, energy, chemistry, and the cosmos.'),
  ('politics', 'Politics, Law & Public Affairs', 'politics-law-and-public-affairs', 'navy',
    'Political theory, government, constitutional and international law, policy, and civic institutions.',
    'Welcome to Politics, Law & Public Affairs — engage in reasoned discussion of governance, law, and public policy.'),
  ('society', 'Society & Culture', 'society-and-culture', 'orange',
    'Sociology, anthropology, communities, traditions, social movements, and civil society.',
    'Welcome to Society & Culture — examine how societies organize, evolve, and express culture.'),
  ('sports', 'Sports, Games & Recreation', 'sports-games-and-recreation', 'gold',
    'Athletics, martial arts, board and video games, outdoor recreation, and hobbies.',
    'Welcome to Sports, Games & Recreation — discuss sports, strategy games, training, and recreational pursuits.')
) AS seed(slug, name, category_slug, accent, description, welcome)
ON CONFLICT (slug) DO NOTHING;

-- Starter Forum categories for every official topic portal
INSERT INTO iveki.forum_categories (portal_id, slug, name, description, accent, position)
SELECT p.id, cat.slug, cat.name, cat.description, cat.accent, cat.position
FROM iveki.portals p
CROSS JOIN (VALUES
  ('general-discussion', 'General Discussion', 'Open conversations, ideas, and news in this field.', 'blue', 0),
  ('questions-and-help', 'Questions & Help', 'Ask questions, clarify concepts, and help others learn.', 'amber', 1),
  ('resources-and-reading', 'Resources & Reading', 'Books, papers, lectures, tools, and study recommendations.', 'teal', 2),
  ('wiki-coordination', 'Wiki Coordination', 'Plan articles, organize wanted pages, and discuss wiki improvements.', 'purple', 3)
) AS cat(slug, name, description, accent, position)
WHERE p.is_official
ON CONFLICT (portal_id, slug) DO NOTHING;

-- Pre-populate each official portal's Wiki categories from its matching domain subcategories
INSERT INTO iveki.wiki_categories (slug, name, description, parent_id, portal_id)
SELECT child.slug, child.name, child.description, NULL, p.id
FROM iveki.portals p
JOIN iveki.wiki_categories root
  ON root.slug = p.official_category_slug AND root.portal_id IS NULL
JOIN iveki.wiki_categories child
  ON child.parent_id = root.id AND child.portal_id IS NULL
WHERE p.is_official AND p.official_category_slug IS NOT NULL
ON CONFLICT DO NOTHING;
