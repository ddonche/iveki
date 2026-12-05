ALTER TABLE iveki.profiles
  ADD COLUMN default_avatar text CHECK (default_avatar ~ '^[0-9]{2}-[a-z][a-z0-9-]*[.]png$');

WITH palette AS (SELECT ARRAY[
    '01-solar.png', '02-crimson.png', '03-lagoon.png', '04-cosmic.png', '05-forest.png', '06-bubblegum.png',
    '07-midnight.png', '08-ocean.png', '09-retro.png', '10-acid.png', '11-glacier.png', '12-peach.png',
    '13-ember.png', '14-plum.png', '15-mint.png', '16-mustard.png', '17-denim.png', '18-cherry.png',
    '19-moss.png', '20-copper.png', '21-neon.png', '22-cobalt.png', '23-sand.png', '24-aubergine.png',
    '25-tangerine.png', '26-marine.png', '27-lilac.png', '28-raspberry.png', '29-slate.png', '30-lemon.png',
    '31-pine.png', '32-coral.png', '33-graphite.png', '34-azure.png', '35-clay.png', '36-orchid.png'
  ] AS names)
UPDATE iveki.profiles SET default_avatar = palette.names[1 + floor(random() * cardinality(palette.names))::int]
FROM palette WHERE default_avatar IS NULL;
