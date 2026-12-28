ALTER TABLE cards DROP CONSTRAINT cards_status_check;
ALTER TABLE cards ADD CONSTRAINT cards_status_check CHECK (status IN ('pending_application','applied','contacting','interviewing','offer','hired','rejected','withdrawn','position_closed','closed'));
ALTER TABLE progress DROP CONSTRAINT progress_stage_check;
ALTER TABLE progress ADD CONSTRAINT progress_stage_check CHECK (stage IN ('pending_application','applied','contacting','interviewing','offer','hired','rejected','withdrawn','position_closed','closed'));
-- Legacy closed rows are retained without guessing a reason. API writes no
-- longer accept closed; constraints retain it for historical reads/restores.
