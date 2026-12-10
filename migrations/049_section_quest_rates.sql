INSERT INTO iveki.civic_work_rates (work_type, label, description, amount_milli, enabled)
VALUES
  ('section', 'Wiki section (< 100 words)', 'Writing a concise section under an empty article heading via Quests.', 50, true),
  ('section_100', 'Wiki section (100+ words)', 'Writing a 100+ word article section via Quests.', 100, true),
  ('section_200', 'Wiki section (200+ words)', 'Writing an in-depth 200+ word article section via Quests.', 200, true)
ON CONFLICT (work_type) DO NOTHING;
