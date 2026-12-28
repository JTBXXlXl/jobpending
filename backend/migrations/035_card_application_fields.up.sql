-- Keep source as a string for existing clients; an empty string means unspecified.
ALTER TABLE cards DROP CONSTRAINT cards_source_check;
ALTER TABLE cards ALTER COLUMN source SET DEFAULT '';
-- Existing cards with a missing role remain readable. New/edited role values
-- are validated by the API without inventing job data for historical records.
