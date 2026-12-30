-- A quote is shown as a picture card. The card is drawn from these, so nothing is stored but the words and the choice of design.
-- An empty design is a quote from before the cards; it is drawn with the first design.
ALTER TABLE iveki.posts ADD COLUMN quote_source text NOT NULL DEFAULT '' CHECK (char_length(quote_source) <= 300);
ALTER TABLE iveki.posts ADD COLUMN quote_design text NOT NULL DEFAULT '' CHECK (char_length(quote_design) <= 40);
ALTER TABLE iveki.posts ADD COLUMN quote_seed int NOT NULL DEFAULT 7 CHECK (quote_seed BETWEEN 1 AND 1000000);
