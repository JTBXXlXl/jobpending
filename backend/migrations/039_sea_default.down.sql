DROP TRIGGER protect_sea_default_delete ON theme_releases;
DROP FUNCTION protect_sea_default();
ALTER TABLE theme_releases DROP CONSTRAINT sea_default_available;
UPDATE theme_releases SET name='默认主题' WHERE theme_id='default' AND version=1 AND name='轻绿日常';
