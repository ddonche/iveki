-- People who join from now on get the 2027 founding badge. Badges already given stay as they are, and so does a year someone set by hand.
ALTER TABLE iveki.site_growth_policy ALTER COLUMN founding_beta_year SET DEFAULT 2027;
UPDATE iveki.site_growth_policy SET founding_beta_year = 2027 WHERE founding_beta_year = 2026;
