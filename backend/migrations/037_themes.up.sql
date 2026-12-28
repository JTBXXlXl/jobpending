CREATE TABLE theme_releases (
 theme_id varchar(64) NOT NULL CHECK (theme_id ~ '^[a-z0-9_-]{1,64}$'),
 version integer NOT NULL CHECK(version > 0),
 name varchar(80) NOT NULL CHECK(length(btrim(name)) > 0),
 description varchar(500) NOT NULL DEFAULT '',
 status text NOT NULL CHECK(status IN ('active','retired')),
 platforms text[] NOT NULL CHECK(cardinality(platforms)>0 AND platforms <@ ARRAY['mp-weixin','app','h5']::text[]),
 required_capabilities text[] NOT NULL DEFAULT '{}',
 sort_order integer NOT NULL DEFAULT 0,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(), retired_at timestamptz,
 PRIMARY KEY(theme_id,version),
 CHECK ((status='retired')=(retired_at IS NOT NULL)),
 CHECK (theme_id<>'default' OR version<>1 OR (status='active' AND platforms @> ARRAY['mp-weixin','app','h5']::text[] AND cardinality(required_capabilities)=0))
);
INSERT INTO theme_releases(theme_id,version,name,status,platforms) VALUES('default',1,'默认主题','active',ARRAY['mp-weixin','app','h5']);
CREATE FUNCTION protect_default_theme() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF OLD.theme_id='default' AND OLD.version=1 THEN
   IF TG_OP='DELETE' THEN RAISE EXCEPTION 'default/v1 is permanent'; END IF;
   IF NEW.theme_id<>OLD.theme_id OR NEW.version<>OLD.version THEN RAISE EXCEPTION 'default/v1 is permanent'; END IF;
 END IF;
 RETURN OLD;
END $$;
CREATE TRIGGER protect_default_theme_delete BEFORE DELETE ON theme_releases FOR EACH ROW EXECUTE FUNCTION protect_default_theme();
-- Immutable release identities; update display metadata/status without changing the primary key.
CREATE FUNCTION immutable_theme_identity() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.theme_id<>OLD.theme_id OR NEW.version<>OLD.version THEN RAISE EXCEPTION 'theme identity is immutable'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER immutable_theme_identity BEFORE UPDATE ON theme_releases FOR EACH ROW EXECUTE FUNCTION immutable_theme_identity();
CREATE TABLE user_theme_preferences (
 user_id uuid PRIMARY KEY REFERENCES users(id),
 theme_id varchar(64) NOT NULL, theme_version integer NOT NULL,
 revision integer NOT NULL CHECK(revision>=0), updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 FOREIGN KEY(theme_id,theme_version) REFERENCES theme_releases(theme_id,version)
);
CREATE TABLE user_theme_switch_events (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES users(id),
 from_theme_id varchar(64) NOT NULL, from_theme_version integer NOT NULL, from_name varchar(80) NOT NULL,
 to_theme_id varchar(64) NOT NULL, to_theme_version integer NOT NULL, to_name varchar(80) NOT NULL,
 preference_revision integer NOT NULL CHECK(preference_revision>0), operation_id uuid NOT NULL,
 reason text NOT NULL CHECK(reason IN ('user_apply','theme_retired','user_restore_default')),
 client_platform text NOT NULL CHECK(client_platform IN ('mp-weixin','app','h5','system')),
 client_version varchar(64) NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(user_id,preference_revision), UNIQUE(user_id,operation_id),
 FOREIGN KEY(from_theme_id,from_theme_version) REFERENCES theme_releases(theme_id,version),
 FOREIGN KEY(to_theme_id,to_theme_version) REFERENCES theme_releases(theme_id,version)
);
CREATE INDEX theme_events_page ON user_theme_switch_events(user_id,created_at DESC,id DESC);
CREATE INDEX theme_preferences_release ON user_theme_preferences(theme_id,theme_version,user_id);
