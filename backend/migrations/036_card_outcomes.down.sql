-- Fail transactionally if new outcomes exist; never collapse user results.
ALTER TABLE cards DROP CONSTRAINT cards_status_check;
ALTER TABLE cards ADD CONSTRAINT cards_status_check CHECK (status IN ('pending_application','applied','contacting','interviewing','offer','closed'));
ALTER TABLE progress DROP CONSTRAINT progress_stage_check;
ALTER TABLE progress ADD CONSTRAINT progress_stage_check CHECK (stage IN ('pending_application','applied','contacting','interviewing','offer','closed'));
