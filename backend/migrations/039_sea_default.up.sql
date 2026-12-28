-- Keep stored preferences and historical identities unchanged.
UPDATE theme_releases SET name='轻绿日常' WHERE theme_id='default' AND version=1;
ALTER TABLE theme_releases ADD CONSTRAINT sea_default_available CHECK (
 theme_id <> 'sea' OR version <> 1 OR
 (status='active' AND platforms @> ARRAY['mp-weixin','app','h5']::text[] AND cardinality(required_capabilities)=0)
);
CREATE FUNCTION protect_sea_default() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 RAISE EXCEPTION 'sea/v1 is permanent';
END $$;
CREATE TRIGGER protect_sea_default_delete BEFORE DELETE ON theme_releases
 FOR EACH ROW WHEN (OLD.theme_id='sea' AND OLD.version=1) EXECUTE FUNCTION protect_sea_default();
