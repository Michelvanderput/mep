-- Veiligheid: tot nu toe markeerde elke opslag van een gerecht de allergenen als "gecontroleerd",
-- ook als niemand ze had bekeken. Een lege lijst zegt dus niets. Zet alle gerechten zonder
-- allergenen terug naar "nog niet gecontroleerd"; de ondernemer bevestigt ze opnieuw
-- (Vandaag toont hoeveel gerechten dat zijn).
UPDATE "menu_items" SET "allergens_checked" = false WHERE cardinality("allergens") = 0;
