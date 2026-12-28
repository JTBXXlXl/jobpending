-- Adding the old check fails transactionally if optional platforms have been
-- saved. Resolve those records explicitly before rollback; never fabricate data.
ALTER TABLE cards ADD CONSTRAINT cards_source_check CHECK (length(btrim(source)) > 0);
ALTER TABLE cards ALTER COLUMN source DROP DEFAULT;
