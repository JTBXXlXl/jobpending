-- Fail closed: archive/export theme data and obtain explicit approval before destructive removal.
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM user_theme_preferences) OR EXISTS(SELECT 1 FROM user_theme_switch_events)
 OR EXISTS(SELECT 1 FROM operations WHERE path='/me/theme') THEN
 RAISE EXCEPTION 'theme data exists: retain tables and roll back application only; archive before removal';
 END IF;
END $$;
DROP TABLE user_theme_switch_events;
DROP TABLE user_theme_preferences;
DROP TABLE theme_releases;
DROP FUNCTION protect_default_theme();
DROP FUNCTION immutable_theme_identity();
